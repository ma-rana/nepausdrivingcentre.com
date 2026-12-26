// Emergency help. Topsolves never logs in to a school's portal. For one hour it may help one person at a time to get back in.
// The state lives in the audit log on purpose: that list only grows, so nobody can hide that help was started.
import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { HelpAction, HelpState } from "@lms/shared";
import { Sessions } from "../auth/sessions";
import { Database, type Tx } from "../core/database";
import { AppError, notFound } from "../core/errors";
import { writeAudit, type AuditEntry } from "../core/records";
import { Jobs } from "../jobs/jobs";
import { tellOwners } from "../people/tell";

const HOUR = 3_600_000, DAY = 24 * HOUR, RECORD = "emergency_help";
const DONE: Record<HelpAction, string> = { UNLOCK: "unlocked an account", END_LOGINS: "ended the logins of an account", RESET_PASSWORD: "asked a person to choose a new password", RESET_TWO_STEP: "reset the two-step login of an account" };
const clock = (d: Date, timeZone: string) => d.toLocaleTimeString("en-AU", { timeZone, hour: "numeric", minute: "2-digit" });
type Actor = AuditEntry["actor"];

@Injectable()
export class Help {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Jobs) private readonly jobs: Jobs, @Inject(Sessions) private readonly sessions: Sessions) {}

  private lock = (tx: Tx, schoolId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`help:${schoolId}`}, 0))`;
  private rows = (tx: Tx, schoolId: string, since = HOUR) =>
    tx.auditLog.findMany({ where: { schoolId, recordType: RECORD, action: { in: ["help.allowed", "help.started", "help.ended"] }, createdAt: { gt: new Date(Date.now() - since) } }, orderBy: { id: "desc" } });

  private async open(tx: Tx, schoolId: string): Promise<{ id: string; state: NonNullable<HelpState> } | null> {
    const rows = await this.rows(tx, schoolId), start = rows.find((r) => r.action !== "help.ended" && !rows.some((e) => e.action === "help.ended" && e.recordId === r.recordId));
    return start ? { id: start.recordId!, state: { by: start.action === "help.allowed" ? "OWNER" : "TOPSOLVES", until: new Date(start.createdAt.getTime() + HOUR).toISOString(), reason: start.reason ?? "" } } : null;
  }
  state = async (schoolId: string): Promise<HelpState> => (await this.db.inSchool(schoolId, (tx) => this.open(tx, schoolId)))?.state ?? null;

  async start(schoolId: string, actor: Exclude<Actor, { type: "SYSTEM" }>, reason: string): Promise<void> {
    const owner = actor.type === "USER";
    await this.db.inSchool(schoolId, async (tx) => {
      await this.lock(tx, schoolId);
      if (await this.open(tx, schoolId)) throw new AppError(409, "HELP_IS_ON", "Emergency help is already on");
      // An owner who stopped it can be reached, so from then on it is theirs to allow.
      const past = owner ? [] : await this.rows(tx, schoolId, DAY);
      if (past.some((r) => r.action === "help.ended" && r.actorType === "USER")) throw new AppError(403, "OWNER_STOPPED_HELP", "The owner stopped the help in the last 24 hours. Ask them to allow it.");
      // One hour a day without an owner. Otherwise it could be restarted every hour while the owner cannot get in to stop it.
      if (past.some((r) => r.action === "help.started")) throw new AppError(403, "HELP_USED", "Topsolves started the help itself in the last 24 hours. Ask an owner to allow it.");
      const id = randomUUID(), branch = await tx.branch.findFirst({ where: { schoolId }, orderBy: { createdAt: "asc" }, select: { timeZone: true } });
      await writeAudit(tx, { schoolId, actor, action: owner ? "help.allowed" : "help.started", recordType: RECORD, recordId: id, reason });
      await tellOwners(tx, this.jobs, schoolId, { type: "SERVICE", onceKey: `help:${id}`, title: owner ? "Emergency help is on" : "Topsolves started emergency help",
        body: `Until ${clock(new Date(Date.now() + HOUR), branch?.timeZone ?? "Australia/Perth")} Topsolves can help people get back into their account. It cannot change prices, payments or lessons. You can stop it in the service portal.` });
    });
  }
  async end(schoolId: string, actor: Actor): Promise<void> {
    await this.db.inSchool(schoolId, async (tx) => {
      await this.lock(tx, schoolId);
      await writeAudit(tx, { schoolId, actor, action: "help.ended", recordType: RECORD, recordId: (await this.need(tx, schoolId)).id });
    });
  }
  private async need(tx: Tx, schoolId: string) {
    const open = await this.open(tx, schoolId);
    if (!open) throw new AppError(403, "HELP_IS_OFF", "Emergency help is off");
    return open;
  }

  /** One person by their exact email. There is no list, and each look is recorded. */
  async find(schoolId: string, adminId: string, email: string) {
    return this.db.inSchool(schoolId, async (tx) => {
      const { id: help } = await this.need(tx, schoolId), user = await tx.user.findFirst({ where: { schoolId, email }, select: { id: true, name: true, role: true, status: true, totpConfirmedAt: true } });
      await writeAudit(tx, { schoolId, actor: { type: "PLATFORM_ADMIN", id: adminId }, action: "help.looked", recordType: "user", recordId: user?.id, after: { help, found: !!user } });
      if (!user) return { person: null };
      const openLogins = new Set((await tx.refreshToken.findMany({ where: { schoolId, userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } }, select: { familyId: true } })).map((t) => t.familyId)).size;
      return { person: { id: user.id, name: user.name, role: user.role, status: user.status, twoStep: user.totpConfirmedAt !== null, openLogins } };
    });
  }

  async act(schoolId: string, adminId: string, { id, action, reason }: { id: string; action: HelpAction; reason: string }): Promise<void> {
    await this.db.inSchool(schoolId, async (tx) => {
      await this.lock(tx, schoolId); // so that nothing happens after the owner pressed stop
      const { id: help } = await this.need(tx, schoolId), where = { schoolId, id }, user = await tx.user.findFirst({ where, select: { status: true, totpConfirmedAt: true } });
      if (!user) throw notFound();
      if (action === "UNLOCK" ? user.status !== "LOCKED" : action !== "END_LOGINS" && user.status !== "ACTIVE") throw new AppError(409, "NOT_NOW", `This account is ${user.status.toLowerCase()}`);
      if (action === "RESET_TWO_STEP" && !user.totpConfirmedAt) throw new AppError(409, "NOT_NOW", "This account has no two-step login");
      if (action === "UNLOCK") await tx.user.updateMany({ where: { ...where, status: "LOCKED" }, data: { status: "ACTIVE" } });
      if (action === "RESET_TWO_STEP") {
        await tx.user.updateMany({ where, data: { totpSecretEnc: null, totpConfirmedAt: null, totpLastStep: null } });
        await tx.backupCode.updateMany({ where: { schoolId, userId: id, usedAt: null }, data: { usedAt: new Date() } });
      }
      // Without its second step an account must not hang on an old password, so both go: the link in the person's own inbox is the proof.
      if (action === "RESET_PASSWORD" || action === "RESET_TWO_STEP") {
        await tx.user.updateMany({ where, data: { passwordHash: "!" } }); // no password fits this
        await this.jobs.sendEmail(tx, { schoolId, userId: id, template: "RESET_PASSWORD" });
      }
      if (action !== "UNLOCK") await this.sessions.end(tx, schoolId, { userId: id });
      await writeAudit(tx, { schoolId, actor: { type: "PLATFORM_ADMIN", id: adminId }, action: `help.${action.toLowerCase()}`, recordType: "user", recordId: id, after: { help }, reason });
      await tellOwners(tx, this.jobs, schoolId, { type: "SERVICE", onceKey: `help:${help}:${randomUUID()}`, title: `Topsolves ${DONE[action]}`, body: "You can see who and why under Activity in the school portal." });
    });
  }
}
