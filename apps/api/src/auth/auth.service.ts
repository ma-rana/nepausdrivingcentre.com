import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type {
  ProveItsYou, EmailRequest, LoginRequest, LoginResponse, RegisterRequest, ResetPasswordRequest,
} from "@lms/shared";
import type { z } from "zod";
import { Database, ENV, type Tx } from "../core/database";
import { AppError, notLoggedIn } from "../core/errors";
import { RateLimit } from "../core/rate-limit";
import { writeAudit, writeSecurityEvent, type SecurityEventType } from "../core/records";
import type { Env } from "../env";
import type { User, UserTokenPurpose } from "../generated/prisma/client";
import { Jobs } from "../jobs/jobs";
import { tell } from "../people/tell";
import { Schools } from "../school/schools";
import type { Principal } from "./access";
import { checkPassword, hashPassword, hashToken, isLeaked, tokenSchool } from "./secrets";
import { Sessions, type Challenge } from "./sessions";
import { TwoStep } from "./two-step";

const wrongLogin = () => new AppError(401, "WRONG_LOGIN", "The email or password is not correct");
const wrongCode = () => new AppError(401, "WRONG_CODE", "The code is not correct");
const badLink = () => new AppError(400, "LINK_NOT_VALID", "This link has expired or was already used");

@Injectable()
export class AuthService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(Database) private readonly db: Database,
    @Inject(Schools) private readonly schools: Schools,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(TwoStep) private readonly twoStep: TwoStep,
    @Inject(RateLimit) private readonly limits: RateLimit,
    @Inject(Jobs) private readonly jobs: Jobs,
  ) {}

  /** Same answer whether or not the email is already used. The email tells the real owner. */
  async register(input: z.output<typeof RegisterRequest>, ip: string): Promise<void> {
    const school = await this.schools.find(input.school);
    await this.limits.hit("register", ip);
    await this.limits.hit("email", school.id, input.email);
    if (school.status === "LIMITED" || school.status === "PAUSED") {
      throw new AppError(409, "REGISTRATION_CLOSED", "Registration is not available right now. Please call the school.");
    }
    await this.refuseLeaked(input.password);
    const passwordHash = await hashPassword(input.password);
    await this.db.inSchool(school.id, async (tx) => {
      const schoolId = school.id;
      const branch = await tx.branch.findFirst({ where: { schoolId, id: input.branchId, status: "ACTIVE" } });
      if (!branch) throw new AppError(400, "BRANCH_NOT_FOUND", "Choose a branch");
      const added = await tx.user.createManyAndReturn({
        data: { schoolId, email: input.email, passwordHash, role: "STUDENT", name: input.name, phone: input.phone },
        skipDuplicates: true,
      });
      const user = added[0];
      if (!user) {
        const existing = await tx.user.findFirstOrThrow({ where: { schoolId, email: input.email } });
        await this.jobs.sendEmail(tx, {
          schoolId, userId: existing.id, // Somebody else may have used this email first. Choosing a new password ends theirs.
          template: existing.emailVerifiedAt ? "ALREADY_REGISTERED" : "INVITE",
        });
        return;
      }
      const student = await tx.student.create({
        data: { schoolId, userId: user.id, branchId: branch.id, transmission: input.transmission },
      });
      await writeAudit(tx, {
        schoolId, actor: { type: "USER", id: user.id }, action: "student.registered", recordType: "student", recordId: student.id,
      });
      await this.jobs.sendEmail(tx, { schoolId, userId: user.id, template: "VERIFY_EMAIL" });
    });
  }

  async login(input: z.output<typeof LoginRequest>, ip: string): Promise<LoginResponse> {
    const school = await this.schools.find(input.school);
    const schoolId = school.id;
    const event = (type: SecurityEventType, success: boolean, accountId?: string) =>
      this.db.inSchool(schoolId, (tx) => writeSecurityEvent(tx, { schoolId, type, success, accountId, ip, device: input.device }));

    try {
      await this.limits.hit("loginAddress", ip);
      await this.limits.hit("loginAccountAddress", schoolId, input.email, ip);
      await this.limits.hit("loginAccount", schoolId, input.email);
    } catch (error) {
      await event("TOO_MANY_ATTEMPTS", false);
      throw error;
    }

    const user = await this.db.inSchool(schoolId, (tx) => tx.user.findFirst({ where: { schoolId, email: input.email } }));
    // Checking the password is slow on purpose, so it stays outside the transaction.
    const correct = await checkPassword(user?.passwordHash, input.password);
    if (!user || !correct || user.status !== "ACTIVE") {
      await event("LOGIN_FAILED", false, user?.id);
      throw wrongLogin();
    }
    await this.limits.clear("loginAccountAddress", schoolId, input.email, ip);
    if ((user.role === "OWNER") !== (input.audience === "OWNER_PORTAL")) {
      throw new AppError(403, "WRONG_PORTAL", user.role === "OWNER" ? "Please use the owner portal" : "Please use the mobile app");
    }
    if (!user.emailVerifiedAt) {
      throw new AppError(403, "EMAIL_NOT_CONFIRMED", "Please confirm your email first. Check your inbox.");
    }
    if (user.role === "OWNER") {
      const { trustedDevice } = input;
      const trusted = user.totpConfirmedAt && trustedDevice && (await this.db.inSchool(schoolId, async (tx) => ((await this.sessions.isTrusted(tx, user, trustedDevice)) ? this.start(tx, user, { ...input, ip, trusted: true }) : null)));
      if (trusted) return { next: "DONE", tokens: trusted };
      const challenge = await this.sessions.challenge({ userId: user.id, schoolId, audience: input.audience, stamp: hashToken(user.passwordHash) });
      return { next: user.totpConfirmedAt ? "TWO_STEP" : "SET_UP_TWO_STEP", challenge };
    }
    const tokens = await this.db.inSchool(schoolId, (tx) => this.start(tx, user, { ...input, ip }));
    return { next: "DONE", tokens };
  }

  private async start(tx: Tx, user: User, o: { audience: Challenge["audience"]; ip: string; device?: string; trusted?: boolean }) {
    await writeSecurityEvent(tx, {
      schoolId: user.schoolId, type: "LOGIN", success: true, accountId: user.id, ip: o.ip, device: o.device, ...(o.trusted ? { detail: { trustedDevice: true } } : {}),
    });
    return this.sessions.create(tx, user, o);
  }

  private async challenged(tx: Tx, c: Challenge): Promise<User> {
    const user = await tx.user.findFirst({ where: { schoolId: c.schoolId, id: c.userId, status: "ACTIVE" } });
    if (!user || hashToken(user.passwordHash) !== c.stamp) throw notLoggedIn();
    return user;
  }

  async twoStepLogin(challenge: string, code: string, ip: string, o: { trust: boolean; device?: string } = { trust: false }) {
    const c = await this.sessions.readChallenge(challenge);
    await this.limits.hit("twoStep", c.userId);
    const tokens = await this.db.inSchool(c.schoolId, async (tx) => {
      const user = await this.challenged(tx, c);
      if (!user.totpConfirmedAt) return null;
      const backup = code.length > 6;
      const correct = backup ? await this.twoStep.useBackupCode(tx, user, code) : await this.twoStep.check(tx, user, code);
      if (!correct || backup) {
        await writeSecurityEvent(tx, {
          schoolId: c.schoolId, type: correct ? "BACKUP_CODE_USED" : "TWO_STEP_FAILED", success: correct, accountId: user.id, ip,
        });
      }
      if (!correct) return null;
      // Not with a backup code: that is for emergencies, often on somebody else's computer.
      const trustedDevice = o.trust && !backup ? await this.sessions.trust(tx, user, o.device) : null;
      if (trustedDevice) await writeSecurityEvent(tx, { schoolId: c.schoolId, type: "DEVICE_TRUSTED", success: true, accountId: user.id, ip, device: o.device });
      return { ...(await this.start(tx, user, { audience: c.audience, ip, device: o.device })), trustedDevice };
    });
    if (!tokens) throw wrongCode();
    await this.limits.clear("twoStep", c.userId);
    return tokens;
  }

  async twoStepSetup(challenge: string) {
    const c = await this.sessions.readChallenge(challenge);
    return this.db.inSchool(c.schoolId, async (tx) => {
      const user = await this.challenged(tx, c);
      if (user.totpConfirmedAt) throw new AppError(409, "ALREADY_SET_UP", "Two-step login is already on");
      const school = await tx.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { name: true } });
      return this.twoStep.begin(tx, user, school.name);
    });
  }

  async twoStepConfirm(challenge: string, code: string, ip: string) {
    const c = await this.sessions.readChallenge(challenge);
    await this.limits.hit("twoStep", c.userId);
    const result = await this.db.inSchool(c.schoolId, async (tx) => {
      const user = await this.challenged(tx, c);
      if (user.totpConfirmedAt || !(await this.twoStep.check(tx, user, code))) return null;
      await tx.user.updateMany({ where: { schoolId: c.schoolId, id: user.id }, data: { totpConfirmedAt: new Date() } });
      const backupCodes = await this.twoStep.newBackupCodes(tx, user);
      await writeSecurityEvent(tx, { schoolId: c.schoolId, type: "TWO_STEP_SET_UP", success: true, accountId: user.id, ip });
      return { backupCodes, tokens: await this.start(tx, user, { audience: c.audience, ip }) };
    });
    if (!result) throw wrongCode();
    await this.limits.clear("twoStep", c.userId);
    return result;
  }

  // --- Managing two-step login while logged in. Being logged in is not enough: somebody may sit at an open computer. ---
  private async owner(tx: Tx, who: Principal): Promise<User & { totpSecretEnc: string; totpConfirmedAt: Date }> {
    const user = await tx.user.findFirstOrThrow({ where: { schoolId: who.schoolId, id: who.userId } });
    if (user.role !== "OWNER" || !user.totpSecretEnc || !user.totpConfirmedAt) throw new AppError(403, "NOT_ALLOWED", "Two-step login is only for owners");
    return user as User & { totpSecretEnc: string; totpConfirmedAt: Date };
  }
  /** Password and a code, both right, then `work` in the same transaction. A wrong try is written down. */
  private async proven<T>(who: Principal, input: z.output<typeof ProveItsYou>, ip: string, work: (tx: Tx, user: Awaited<ReturnType<AuthService["owner"]>>) => Promise<T>): Promise<T> {
    const { schoolId, userId } = who;
    const before = await this.db.inSchool(schoolId, (tx) => this.owner(tx, who));
    await this.limits.hit("twoStep", userId);
    const password = await checkPassword(before.passwordHash, input.password);
    const result = await this.db.inSchool(schoolId, async (tx) => {
      const user = await this.owner(tx, who);
      if (password && user.passwordHash === before.passwordHash && (await this.twoStep.prove(tx, user, input.code))) return { value: await work(tx, user) };
      await writeSecurityEvent(tx, { schoolId, type: "TWO_STEP_FAILED", success: false, accountId: userId, ip });
      return null;
    });
    if (!result) throw new AppError(401, "WRONG_PROOF", "The password or the code is not correct. Each code works once: wait for the next one.");
    await this.limits.clear("twoStep", userId);
    return result.value;
  }
  private changed(tx: Tx, who: Principal, title: string) {
    return tell(tx, this.jobs, who.schoolId, [who.userId], { type: "SECURITY", onceKey: `security:${randomUUID()}`, title, body: "If this was not you, choose a new password now with “Forgot password” and call us." });
  }

  twoStepStatus = (who: Principal) => this.db.inSchool(who.schoolId, async (tx) => {
    const user = await this.owner(tx, who), devices = await this.sessions.trustedDevices(tx, user);
    return {
      onSince: user.totpConfirmedAt.toISOString(), backupCodesLeft: await tx.backupCode.count({ where: { schoolId: who.schoolId, userId: user.id, usedAt: null } }),
      devices: devices.map((d) => ({ device: d.device, since: d.createdAt.toISOString(), until: d.expiresAt.toISOString() })),
    };
  });
  renewBackupCodes = (who: Principal, input: z.output<typeof ProveItsYou>, ip: string) => this.proven(who, input, ip, async (tx, user) => {
    const backupCodes = await this.twoStep.newBackupCodes(tx, user);
    await writeSecurityEvent(tx, { schoolId: who.schoolId, type: "BACKUP_CODES_RENEWED", success: true, accountId: user.id, ip });
    await this.changed(tx, who, "New backup codes were made for your account");
    return { backupCodes };
  });
  forgetDevices = (who: Principal, ip: string) => this.db.inSchool(who.schoolId, async (tx) => {
    const user = await this.owner(tx, who);
    await this.sessions.forgetDevices(tx, user);
    await writeSecurityEvent(tx, { schoolId: who.schoolId, type: "DEVICES_FORGOTTEN", success: true, accountId: user.id, ip });
  });
  newPhone = (who: Principal, input: z.output<typeof ProveItsYou>, ip: string) => this.proven(who, input, ip, async (tx, user) => {
    const { name } = await tx.school.findUniqueOrThrow({ where: { id: who.schoolId }, select: { name: true } });
    const { sealed, ...shown } = this.twoStep.offer(user, name);
    return { ...shown, change: await this.sessions.newPhone(user, sealed, user.totpSecretEnc) };
  });
  async confirmNewPhone(who: Principal, change: string, code: string, ip: string) {
    const { schoolId, userId } = who;
    await this.limits.hit("twoStep", userId);
    const result = await this.db.inSchool(schoolId, async (tx) => {
      const user = await this.owner(tx, who), sealed = await this.sessions.readNewPhone(change, user);
      if (!sealed) return "OLD" as const;
      // A different key counts its codes from the start again. The condition lets only one of two requests win.
      const swapped = await tx.user.updateMany({ where: { schoolId, id: userId, totpSecretEnc: user.totpSecretEnc }, data: { totpSecretEnc: sealed, totpLastStep: null, totpConfirmedAt: new Date() } });
      if (swapped.count !== 1 || !(await this.twoStep.check(tx, { ...user, totpSecretEnc: sealed }, code))) {
        await tx.user.updateMany({ where: { schoolId, id: userId, totpSecretEnc: sealed }, data: { totpSecretEnc: user.totpSecretEnc, totpLastStep: user.totpLastStep, totpConfirmedAt: user.totpConfirmedAt } });
        return null;
      }
      const backupCodes = await this.twoStep.newBackupCodes(tx, user);
      await this.sessions.endOthers(tx, user, who.familyId); // the lost phone's owner may be logged in somewhere
      await writeSecurityEvent(tx, { schoolId, type: "TWO_STEP_MOVED", success: true, accountId: userId, ip });
      await this.changed(tx, who, "Two-step login was moved to a new phone");
      return { backupCodes };
    });
    if (result === "OLD") throw new AppError(409, "START_AGAIN", "This took too long. Please start again.");
    if (!result) throw wrongCode();
    await this.limits.clear("twoStep", userId);
    return result;
  }

  /** `pushToken`: this phone stops getting the person's messages. */
  async logout(who: Principal, pushToken?: string): Promise<void> {
    const { schoolId, userId, familyId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      await this.sessions.end(tx, schoolId, { familyId });
      if (pushToken) await tx.pushToken.deleteMany({ where: { schoolId, userId, token: pushToken } });
    });
  }

  async logoutAll(who: Principal, ip: string): Promise<void> {
    await this.db.inSchool(who.schoolId, async (tx) => {
      await this.sessions.end(tx, who.schoolId, { userId: who.userId });
      await writeSecurityEvent(tx, { schoolId: who.schoolId, type: "LOGOUT_ALL", success: true, accountId: who.userId, ip });
    });
  }

  /** "Forgot password", and "send the confirmation again". Always the same answer. */
  async sendLink(input: z.output<typeof EmailRequest>, template: "RESET_PASSWORD" | "VERIFY_EMAIL", ip: string): Promise<void> {
    const { id: schoolId } = await this.schools.find(input.school);
    await this.limits.hit("emailAddress", ip);
    await this.limits.hit("email", schoolId, input.email);
    await this.db.inSchool(schoolId, async (tx) => {
      const user = await tx.user.findFirst({ where: { schoolId, email: input.email, status: "ACTIVE" } });
      if (!user || (template === "VERIFY_EMAIL" && user.emailVerifiedAt)) return;
      await this.jobs.sendEmail(tx, { schoolId, userId: user.id, template });
    });
  }

  /** Uses a link once and returns its user id. */
  private async useLink(tx: Tx, schoolId: string, token: string, purposes: UserTokenPurpose[]): Promise<string> {
    const row = await tx.userToken.findFirst({
      where: { schoolId, tokenHash: hashToken(token), purpose: { in: purposes }, user: { status: "ACTIVE" } },
    });
    if (!row) throw badLink();
    const used = await tx.userToken.updateMany({
      where: { schoolId, id: row.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() },
    });
    if (used.count !== 1) throw badLink();
    return row.userId;
  }

  async verifyEmail(token: string): Promise<void> {
    const schoolId = tokenSchool(token);
    if (!schoolId) throw badLink();
    await this.db.inSchool(schoolId, async (tx) => {
      const id = await this.useLink(tx, schoolId, token, ["VERIFY_EMAIL"]);
      await tx.user.updateMany({ where: { schoolId, id }, data: { emailVerifiedAt: new Date() } });
    });
  }

  async resetPassword({ token, password }: z.output<typeof ResetPasswordRequest>, ip: string): Promise<void> {
    const schoolId = tokenSchool(token);
    if (!schoolId) throw badLink();
    await this.refuseLeaked(password);
    const passwordHash = await hashPassword(password);
    await this.db.inSchool(schoolId, async (tx) => {
      const id = await this.useLink(tx, schoolId, token, ["RESET_PASSWORD", "INVITE"]);
      const user = await tx.user.findFirstOrThrow({ where: { schoolId, id } });
      // The link proves the person can read this inbox, so the email is confirmed too.
      await tx.user.updateMany({
        where: { schoolId, id }, data: { passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
      });
      await tx.userToken.updateMany({ where: { schoolId, userId: id, usedAt: null }, data: { usedAt: new Date() } });
      await this.sessions.end(tx, schoolId, { userId: id });
      await writeSecurityEvent(tx, { schoolId, type: "PASSWORD_RESET", success: true, accountId: id, ip });
    });
  }

  private async refuseLeaked(password: string): Promise<void> {
    if (this.env.NODE_ENV !== "test" && (await isLeaked(password))) {
      throw new AppError(400, "PASSWORD_LEAKED", "This password was found in a data leak. Please choose another.");
    }
  }
}
