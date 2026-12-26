// What the service portal shows about one school. Counts only: no student, booking or payment ever leaves here.
import { statfs } from "node:fs/promises";
import { freemem, totalmem } from "node:os";
import { Inject, Injectable } from "@nestjs/common";
import { FEATURE_NAMES, REQUEST_ANSWERS, type FeatureName, type ServiceInvoice, type ServiceRequest, type ServiceView } from "@lms/shared";
import { Database } from "../core/database";
import { usage } from "../people/common";
import { isOff } from "../school/features";
import { Help } from "./help";
import { Schools } from "../school/schools";

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
/** Saved as the end of the last day (UTC), shown as that day. */
export const lastDay = (d: Date | null | undefined) => (d ? new Date(d.getTime() - 1).toISOString().slice(0, 10) : null);
export const endOf = (day: string | null) => (day ? new Date(Date.parse(day) + 86_400_000) : null);

@Injectable()
export class ServiceViews {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Schools) private readonly schools: Schools, @Inject(Help) private readonly help: Help) {}

  /** A request is a message and later one answer. Neither ever changes, so both live in the audit log. */
  async requests(schoolId: string): Promise<ServiceRequest[]> {
    const rows = await this.db.platform.auditLog.findMany({ where: { schoolId, recordType: "feature_request" }, orderBy: { id: "desc" }, take: 200 });
    return rows.filter((r) => r.action === "request.sent").slice(0, 50).map((r) => {
      const a = rows.find((x) => x.action === "request.answered" && x.recordId === r.recordId), { feature = null } = (r.after ?? {}) as { feature?: FeatureName | null }, state = (a?.after as { state?: string } | undefined)?.state;
      return { id: r.recordId!, feature, message: r.reason ?? "", at: r.createdAt.toISOString(), state: REQUEST_ANSWERS.find((s) => s === state) ?? "OPEN", answer: a?.reason ?? null, answeredAt: iso(a?.createdAt) };
    });
  }

  async view(schoolId: string, o: { drafts: boolean }): Promise<ServiceView> {
    const { platform } = this.db, now = new Date();
    const school = await platform.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, status: true, subdomain: true, ownDomain: true, planEndsAt: true, plan: true } });
    const [features, limits, invoices, requests, backup, worker] = await Promise.all([
      platform.schoolFeature.findMany({ where: { schoolId } }), platform.schoolLimit.findMany({ where: { schoolId, OR: [{ endsAt: null }, { endsAt: { gt: now } }] } }),
      platform.platformInvoice.findMany({ where: { schoolId, ...(o.drafts ? {} : { sentAt: { not: null } }) }, orderBy: { month: "desc" }, take: 36 }), this.requests(schoolId),
      this.db.withoutSchool.webhookEvent.findFirst({ where: { provider: "backup" }, orderBy: { createdAt: "desc" } }),
      this.db.withoutSchool.$queryRaw<{ recent: boolean }[]>`SELECT coalesce(max(completed_on) FILTER (WHERE name = 'holds' AND state = 'completed') > now() - interval '5 minutes', false) AS recent FROM pgboss.job`,
    ]);
    const { used, lessons30 } = await this.db.inSchool(schoolId, async (tx) => ({
      used: await usage(tx, schoolId), lessons30: await tx.booking.count({ where: { schoolId, status: "COMPLETED", startsAt: { gt: new Date(now.getTime() - 30 * 86_400_000) } } }),
    }));
    const standard = { INSTRUCTORS: school.plan.maxInstructors, ACTIVE_STUDENTS: school.plan.maxActiveStudents, BRANCHES: school.plan.maxBranches };
    return {
      school: { name: school.name, status: school.status, portalUrl: this.schools.portalUrl(school, "/") }, lessons30, requests,
      plan: { code: school.plan.code, name: school.plan.name, monthlyCents: school.plan.monthlyCents, endsOn: lastDay(school.planEndsAt) },
      features: FEATURE_NAMES.map((name) => { const row = features.find((f) => f.name === name), off = isOff(row, now); return { name, on: !off, endsOn: off ? null : lastDay(row?.endsAt) }; }),
      usage: used.map((u) => ({ ...u, standard: standard[u.name], endsOn: lastDay(limits.find((l) => l.name === u.name)?.endsAt) })),
      invoices: invoices.map((i) => ({ id: i.id, number: `TS-${String(i.number).padStart(4, "0")}`, month: i.month.toISOString().slice(0, 7), amountCents: i.amountCents, lines: i.lines as ServiceInvoice["lines"], sentAt: iso(i.sentAt), paidAt: iso(i.paidAt) })),
      help: await this.help.state(schoolId),
      health: { worker: worker[0]?.recent ?? false, lastBackupAt: iso(backup?.createdAt) },
    };
  }

  /** For Topsolves only: the server, and which kinds of job failed in the last day. */
  async server() {
    const disk = await statfs("."), memory = process.availableMemory?.() ?? freemem();
    const failed = await this.db.withoutSchool.$queryRaw<{ name: string; count: number }[]>`SELECT name, count(*)::int AS count FROM pgboss.job WHERE state = 'failed' AND completed_on > now() - interval '1 day' GROUP BY name ORDER BY name`;
    return { failedJobs: failed, server: { diskFreePercent: Math.round((disk.bavail / disk.blocks) * 100), memoryFreePercent: Math.min(100, Math.round((memory / totalmem()) * 100)), upHours: Math.floor(process.uptime() / 3600) } };
  }
}
