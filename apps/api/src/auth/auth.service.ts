import { Inject, Injectable } from "@nestjs/common";
import type {
  EmailRequest, LoginRequest, LoginResponse, RegisterRequest, ResetPasswordRequest,
} from "@lms/shared";
import type { z } from "zod";
import { Database, ENV, type Tx } from "../core/database";
import { AppError, notLoggedIn } from "../core/errors";
import { RateLimit } from "../core/rate-limit";
import { writeAudit, writeSecurityEvent, type SecurityEventType } from "../core/records";
import type { Env } from "../env";
import type { User, UserTokenPurpose } from "../generated/prisma/client";
import { Jobs } from "../jobs/jobs";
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
      const challenge = await this.sessions.challenge({ userId: user.id, schoolId, audience: input.audience });
      return { next: user.totpConfirmedAt ? "TWO_STEP" : "SET_UP_TWO_STEP", challenge };
    }
    const tokens = await this.db.inSchool(schoolId, (tx) => this.start(tx, user, { ...input, ip }));
    return { next: "DONE", tokens };
  }

  private async start(tx: Tx, user: User, o: { audience: Challenge["audience"]; ip: string; device?: string }) {
    await writeSecurityEvent(tx, {
      schoolId: user.schoolId, type: "LOGIN", success: true, accountId: user.id, ip: o.ip, device: o.device,
    });
    return this.sessions.create(tx, user, o);
  }

  private async challenged(tx: Tx, c: Challenge): Promise<User> {
    const user = await tx.user.findFirst({ where: { schoolId: c.schoolId, id: c.userId, status: "ACTIVE" } });
    if (!user) throw notLoggedIn();
    return user;
  }

  async twoStepLogin(challenge: string, code: string, ip: string) {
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
      return correct ? this.start(tx, user, { audience: c.audience, ip }) : null;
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
