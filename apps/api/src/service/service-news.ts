// Tells each side what the other one did. The worker looks at the audit log, so nothing is lost after a restart.
import { Inject, Injectable } from "@nestjs/common";
import { formatAud } from "@lms/shared";
import { Database } from "../core/database";
import { Jobs } from "../jobs/jobs";
import { Mailer } from "../jobs/mailer";
import { tellOwners } from "../people/tell";

type After = { title?: string; on?: boolean; amountCents?: number; month?: string } | null;
const NEWS: Record<string, (a: After) => { title: string; body: string }> = {
  "feature.switched": (a) => ({ title: `${a?.title}: now ${a?.on ? "on" : "off"}`, body: "Topsolves changed this service. You can see all services in the service portal." }),
  "plan.changed": () => ({ title: "Your plan was changed", body: "See your plan and limits in the service portal." }),
  "request.answered": () => ({ title: "Topsolves answered your request", body: "Read the answer in the service portal." }),
  "invoice.sent": (a) => ({ title: `Topsolves invoice for ${a?.month}`, body: a?.amountCents ? `${formatAud(a.amountCents)} to pay. See it in the service portal.` : "There is nothing to pay. See it in the service portal." }),
};

@Injectable()
export class ServiceNews {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Jobs) private readonly jobs: Jobs, @Inject(Mailer) private readonly mailer: Mailer) {}

  async run(now = new Date()): Promise<void> {
    const { platform, withoutSchool } = this.db;
    const events = await platform.auditLog.findMany({ where: { action: { in: ["request.sent", ...Object.keys(NEWS)] }, createdAt: { gt: new Date(now.getTime() - 86_400_000) } }, orderBy: { id: "asc" }, take: 500 });
    for (const e of events) {
      const news = NEWS[e.action];
      if (news) { // each message has its event's id, so it is sent once
        await this.db.inSchool(e.schoolId, (tx) => tellOwners(tx, this.jobs, e.schoolId, { type: "SERVICE", onceKey: `service:${e.id}`, ...news(e.after as After) }));
        continue;
      }
      const mark = { provider: "service-news", eventId: e.id };
      if (await withoutSchool.webhookEvent.findFirst({ where: mark })) continue;
      const school = await platform.school.findUniqueOrThrow({ where: { id: e.schoolId }, select: { name: true } });
      for (const { email } of await platform.platformAdmin.findMany({ where: { status: "ACTIVE", isTopSolves: true }, select: { email: true } })) {
        await this.mailer.deliver({ to: email, subject: `New request: ${school.name}`, text: "The school asked for something. Read and answer it in the service portal." });
      }
      await withoutSchool.webhookEvent.createMany({ data: mark, skipDuplicates: true });
    }
  }
}
