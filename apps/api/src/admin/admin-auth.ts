// Logins for the security portal of one school, and for the service portal of Topsolves (nadc.topsolves.com/topsolves). Admins are in another table than the school's people, and their tokens open nothing else.
// There is no long login: after 8 hours the admin logs in again with password and code.
import { createHash, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { jwtVerify, SignJWT } from "jose";
import { Secret, TOTP } from "otpauth";
import { checkPassword, open, seal } from "../auth/secrets";
import { Database, ENV } from "../core/database";
import { AppError, notLoggedIn } from "../core/errors";
import { RateLimit } from "../core/rate-limit";
import { writeSecurityEvent, type SecurityEventType } from "../core/records";
import type { Env } from "../env";
import { Schools } from "../school/schools";

export type AdminPortal = "ADMIN_PORTAL" | "TOPSOLVES_PORTAL"; // a login for one never opens the other
export interface AdminPrincipal { adminId: string; schoolId: string; login: string }
const HOURS = 8, PERIOD = 30, CHALLENGE = "ADMIN_CHALLENGE", WAITING = "waiting:"; // before the first correct code
const wrong = () => new AppError(401, "WRONG_LOGIN", "The email or password is not correct");

@Injectable()
export class AdminAuth {
  private readonly key: Uint8Array;
  constructor(@Inject(ENV) private readonly env: Env, @Inject(Database) private readonly db: Database, @Inject(RateLimit) private readonly limits: RateLimit, @Inject(Schools) private readonly schools: Schools) {
    this.key = new TextEncoder().encode(env.ACCESS_TOKEN_SECRET);
  }
  private sign = (audience: string, adminId: string, claims: Record<string, string>, until: Date) =>
    new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setIssuer("lms").setAudience(audience).setSubject(adminId).setJti(randomUUID()).setIssuedAt().setExpirationTime(until).sign(this.key);
  private async read(token: string, audience: string) {
    try {
      const { sub, jti, school, stamp, portal } = (await jwtVerify(token, this.key, { issuer: "lms", audience, algorithms: ["HS256"] })).payload;
      return typeof school === "string" && typeof stamp === "string" && sub && jti ? { adminId: sub, schoolId: school, stamp, login: jti, portal: portal === "TOPSOLVES_PORTAL" ? ("TOPSOLVES_PORTAL" as const) : ("ADMIN_PORTAL" as const) } : null;
    } catch {
      return null;
    }
  }
  /** A new password or a new two-step secret ends every login that was made before it. */
  private stamp = (a: { passwordHash: string; totpSecretEnc: string | null }) => createHash("sha256").update(`${a.passwordHash}|${a.totpSecretEnc}`).digest("base64url").slice(0, 22);
  /** The security portal is for an admin of this school, never for Topsolves: there it could lock an owner without the messages and the stop of emergency help. Read each time, so a removed admin stops at once. */
  private find = (portal: AdminPortal, schoolId: string, who: { id: string } | { email: string }) =>
    this.db.platform.platformAdmin.findFirst({ where: { ...who, status: "ACTIVE", ...(portal === "ADMIN_PORTAL" ? { isTopSolves: false, adminSchools: { some: { schoolId } } } : { isTopSolves: true }) } });
  private event = (schoolId: string, type: SecurityEventType, success: boolean, ip: string, adminId?: string) =>
    this.db.inSchool(schoolId, (tx) => writeSecurityEvent(tx, { schoolId, type, success, ip, detail: { admin: adminId ?? true } }));

  async login(input: { host: string; email: string; password: string }, ip: string, portal: AdminPortal = "ADMIN_PORTAL") {
    const { id: schoolId } = await this.schools.find({ host: input.host.replace(/^admin\./, "portal.") });
    try {
      await this.limits.hit("loginAddress", ip);
      await this.limits.hit("loginAccountAddress", "admin", input.email, ip);
      await this.limits.hit("loginAccount", "admin", input.email);
    } catch (error) {
      await this.event(schoolId, "TOO_MANY_ATTEMPTS", false, ip);
      throw error;
    }
    const admin = await this.find(portal, schoolId, { email: input.email }), correct = await checkPassword(admin?.passwordHash, input.password);
    if (!admin || !correct) {
      await this.event(schoolId, "LOGIN_FAILED", false, ip, admin?.id);
      throw wrong();
    }
    const ready = admin.totpSecretEnc !== null && !admin.totpSecretEnc.startsWith(WAITING);
    return { next: ready ? "TWO_STEP" : "SET_UP_TWO_STEP", challenge: await this.sign(CHALLENGE, admin.id, { school: schoolId, stamp: "", portal }, new Date(Date.now() + 5 * 60_000)) };
  }
  private async challenged(challenge: string) {
    const c = await this.read(challenge, CHALLENGE), admin = c && (await this.find(c.portal, c.schoolId, { id: c.adminId }));
    if (!admin) throw notLoggedIn();
    return { admin, schoolId: c.schoolId, portal: c.portal };
  }
  private totp = (email: string, secret: string) => new TOTP({ issuer: "Topsolves", label: email, period: PERIOD, secret: Secret.fromBase32(secret) });

  async setUp(challenge: string) {
    const { admin } = await this.challenged(challenge), secret = new Secret({ size: 20 }).base32;
    const { count } = await this.db.platform.platformAdmin.updateMany({
      where: { id: admin.id, OR: [{ totpSecretEnc: null }, { totpSecretEnc: { startsWith: WAITING } }] }, data: { totpSecretEnc: WAITING + seal(secret, this.env.TOTP_ENCRYPTION_KEY, admin.id) },
    });
    if (!count) throw new AppError(409, "ALREADY_SET_UP", "Two-step login is already on");
    return { secret, uri: this.totp(admin.email, secret).toString(), account: admin.email };
  }
  /** The first correct code also finishes the set-up. */
  async twoStep(challenge: string, code: string, ip: string) {
    const { admin, schoolId, portal } = await this.challenged(challenge);
    await this.limits.hit("twoStep", admin.id);
    const sealed = admin.totpSecretEnc?.replace(WAITING, ""), delta = sealed ? this.totp(admin.email, open(sealed, this.env.TOTP_ENCRYPTION_KEY, admin.id)).validate({ token: code, window: 1 }) : null;
    // Each code works once: the second insert of the same step adds nothing.
    const fresh = delta !== null && (await this.once("admin-code", `${admin.id}:${Math.floor(Date.now() / 1000 / PERIOD) + delta}`));
    if (!fresh) {
      await this.event(schoolId, "TWO_STEP_FAILED", false, ip, admin.id);
      throw new AppError(401, "WRONG_CODE", "The code is not correct");
    }
    if (admin.totpSecretEnc!.startsWith(WAITING)) await this.db.platform.platformAdmin.update({ where: { id: admin.id }, data: { totpSecretEnc: sealed! } });
    await this.limits.clear("twoStep", admin.id);
    await this.event(schoolId, "LOGIN", true, ip, admin.id);
    const until = new Date(Date.now() + HOURS * 3_600_000);
    return { accessToken: await this.sign(portal, admin.id, { school: schoolId, stamp: this.stamp({ ...admin, totpSecretEnc: sealed! }) }, until), accessExpiresAt: until.toISOString() };
  }
  private once = async (provider: string, eventId: string) => (await this.db.withoutSchool.webhookEvent.createMany({ data: { provider, eventId }, skipDuplicates: true })).count === 1;

  async check(token: string, portal: AdminPortal = "ADMIN_PORTAL"): Promise<AdminPrincipal | null> {
    const t = await this.read(token, portal);
    if (!t || (await this.db.withoutSchool.webhookEvent.findFirst({ where: { provider: "admin-logout", eventId: t.login } }))) return null;
    const admin = await this.find(portal, t.schoolId, { id: t.adminId });
    return admin && this.stamp(admin) === t.stamp ? { adminId: t.adminId, schoolId: t.schoolId, login: t.login } : null;
  }
  logout = (who: AdminPrincipal) => this.once("admin-logout", who.login);
}
