// The security portal of one school. No student, booking or money pages: only accounts, logins and the audit trail.
import { Body, Controller, Get, HttpCode, Inject, Ip, Post, Query } from "@nestjs/common";
import {
  AccountAction, AccountQuery, AccountView, AdminAuditList, AdminAuditQuery, AdminLoginRequest, AdminLoginResponse, AdminMe, AdminToken, ChallengeRequest, Ok, SecurityList, SecurityOverview, SecurityQuery, TwoStepRequest, TwoStepSetupResponse,
} from "@lms/shared";
import { AdminOnly, Public, WhichAdmin } from "../auth/access";
import { Sessions } from "../auth/sessions";
import { Database } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import { Jobs } from "../jobs/jobs";
import { AdminAuth, type AdminPrincipal } from "./admin-auth";

const LIMIT = 50;
@Controller("admin")
export class AdminController {
  constructor(@Inject(AdminAuth) private readonly auth: AdminAuth, @Inject(Database) private readonly db: Database, @Inject(Sessions) private readonly sessions: Sessions, @Inject(Jobs) private readonly jobs: Jobs) {}

  @Public() @Post("login") @HttpCode(200)
  async adminLogin(@Body() body: unknown, @Ip() ip: string) {
    return AdminLoginResponse.parse(await this.auth.login(parse(AdminLoginRequest, body), ip));
  }
  @Public() @Post("two-step/setup") @HttpCode(200)
  async adminSetUp(@Body() body: unknown) {
    return TwoStepSetupResponse.parse(await this.auth.setUp(parse(ChallengeRequest, body).challenge));
  }
  @Public() @Post("two-step") @HttpCode(200)
  async adminTwoStep(@Body() body: unknown, @Ip() ip: string) {
    const { challenge, code } = parse(TwoStepRequest, body);
    return AdminToken.parse(await this.auth.twoStep(challenge, code, ip));
  }
  @AdminOnly() @Post("logout") @HttpCode(200)
  async logout(@WhichAdmin() who: AdminPrincipal) {
    await this.auth.logout(who);
    return Ok.parse({ ok: true });
  }

  @AdminOnly() @Get("me")
  async me(@WhichAdmin() { adminId, schoolId }: AdminPrincipal) {
    const { email } = await this.db.platform.platformAdmin.findUniqueOrThrow({ where: { id: adminId }, select: { email: true } }), school = await this.db.platform.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, status: true } });
    return AdminMe.parse({ email, school: school.name, schoolStatus: school.status });
  }
  @AdminOnly() @Get("overview")
  async overview(@WhichAdmin() { schoolId }: AdminPrincipal) {
    const { platform } = this.db, createdAt = { gte: new Date(Date.now() - 86_400_000) }, count = (type: string) => platform.securityEvent.count({ where: { schoolId, type, createdAt } });
    const [logins, failedLogins, tooMany, exports, locked, paymentProblems, jobs] = await Promise.all([
      count("LOGIN"), count("LOGIN_FAILED"), count("TOO_MANY_ATTEMPTS"), count("EXPORT"), platform.user.count({ where: { schoolId, status: "LOCKED" } }),
      platform.auditLog.count({ where: { schoolId, action: "payment.mismatch", createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } } }),
      this.db.withoutSchool.$queryRaw<{ recent: boolean; failed: number }[]>`SELECT coalesce(max(completed_on) FILTER (WHERE name = 'holds' AND state = 'completed') > now() - interval '5 minutes', false) AS recent,
        (count(*) FILTER (WHERE state = 'failed' AND completed_on > now() - interval '1 day' AND data->>'schoolId' = ${schoolId}))::int AS failed FROM pgboss.job`,
    ]);
    return SecurityOverview.parse({ day: { logins, failedLogins, tooMany, exports }, locked, health: { worker: jobs[0]?.recent ?? false, failedJobs: jobs[0]?.failed ?? 0, paymentProblems } });
  }
  @AdminOnly() @Get("security-events")
  async events(@WhichAdmin() { schoolId }: AdminPrincipal, @Query() query: unknown) {
    const { type, accountId, cursor } = parse(SecurityQuery, query);
    const rows = await this.db.platform.securityEvent.findMany({ where: { schoolId, type, accountId, ...(cursor ? { id: { lt: cursor } } : {}) }, orderBy: { id: "desc" }, take: LIMIT + 1 }), items = rows.slice(0, LIMIT);
    return SecurityList.parse({ items: items.map((r) => ({ ...r, at: r.createdAt.toISOString() })), nextCursor: rows.length > LIMIT ? items.at(-1)!.id : null });
  }
  /** Reasons are free text and may hold a name, so this portal only says that there is one. */
  @AdminOnly() @Get("audit-log")
  async audit(@WhichAdmin() { schoolId }: AdminPrincipal, @Query() query: unknown) {
    const { cursor } = parse(AdminAuditQuery, query);
    const rows = await this.db.platform.auditLog.findMany({ where: { schoolId, ...(cursor ? { id: { lt: cursor } } : {}) }, orderBy: { id: "desc" }, take: LIMIT + 1 }), items = rows.slice(0, LIMIT);
    return AdminAuditList.parse({ items: items.map((r) => ({ ...r, at: r.createdAt.toISOString(), hasReason: !!r.reason })), nextCursor: rows.length > LIMIT ? items.at(-1)!.id : null });
  }

  @AdminOnly() @Get("account")
  async account(@WhichAdmin() { adminId, schoolId }: AdminPrincipal, @Query() query: unknown) {
    const { id } = parse(AccountQuery, query), { platform } = this.db;
    const user = await platform.user.findFirst({ where: { schoolId, id }, select: { id: true, role: true, status: true } });
    if (!user) throw notFound();
    const openLogins = new Set((await platform.refreshToken.findMany({ where: { schoolId, userId: id, revokedAt: null }, select: { id: true } })).map((t) => t.id)).size;
    const allowed = await platform.supportAccess.findFirst({ where: { schoolId, adminId, endsAt: { gt: new Date() } } });
    // Seeing a person is itself recorded, in the same step.
    const person = allowed && (await this.db.inSchool(schoolId, async (tx) => {
      await writeAudit(tx, { schoolId, actor: { type: "PLATFORM_ADMIN", id: adminId }, action: "support.viewed", recordType: "user", recordId: id, after: { supportAccessId: allowed.id } });
      return tx.user.findFirstOrThrow({ where: { schoolId, id }, select: { name: true, email: true, phone: true } });
    }));
    return AccountView.parse({ ...user, openLogins, person: person || null });
  }
  @AdminOnly() @Post("account") @HttpCode(200)
  async act(@WhichAdmin() { adminId, schoolId }: AdminPrincipal, @Body() body: unknown) {
    const { id, action, reason } = parse(AccountAction, body);
    await this.db.inSchool(schoolId, async (tx) => {
      const user = await tx.user.findFirst({ where: { schoolId, id } });
      if (!user) throw notFound();
      if (action === "UNLOCK" ? user.status !== "LOCKED" : action === "END_LOGINS" ? false : user.status !== "ACTIVE") throw new AppError(409, "NOT_NOW", `This account is ${user.status.toLowerCase()}`);
      if (action === "LOCK" || action === "UNLOCK") await tx.user.updateMany({ where: { schoolId, id }, data: { status: action === "LOCK" ? "LOCKED" : "ACTIVE" } });
      if (action === "FORCE_RESET") {
        await tx.user.updateMany({ where: { schoolId, id }, data: { passwordHash: "!" } }); // no password fits this
        await this.jobs.sendEmail(tx, { schoolId, userId: id, template: "RESET_PASSWORD" });
      }
      if (action !== "UNLOCK") await this.sessions.end(tx, schoolId, { userId: id });
      await writeAudit(tx, { schoolId, actor: { type: "PLATFORM_ADMIN", id: adminId }, action: `account.${action.toLowerCase()}`, recordType: "user", recordId: id, before: { status: user.status }, reason });
    });
    return Ok.parse({ ok: true });
  }
}
