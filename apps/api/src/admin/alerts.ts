import { Inject, Injectable } from "@nestjs/common";
import { Database } from "../core/database";
import { Mailer } from "../jobs/mailer";

const TEXT: Record<string, string> = {
  TOO_MANY_ATTEMPTS: "Too many failed logins", REFRESH_TOKEN_REUSED: "An old login was used again. It may be stolen, so it was ended", EXPORT: "A large export of the school's data", TWO_STEP_FAILED: "Wrong two-step codes",
};
const LARGE = 100;

/** Emails the school's admins about security events. At most once an hour for each kind, and without names. */
@Injectable()
export class Alerts {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Mailer) private readonly mailer: Mailer) {}

  async run(now = new Date()): Promise<void> {
    const events = await this.db.platform.securityEvent.findMany({ where: { type: { in: Object.keys(TEXT) }, createdAt: { gt: new Date(now.getTime() - 30 * 60_000) } }, orderBy: { id: "asc" }, take: 5000 });
    const groups = new Map<string, { schoolId: string; type: string; count: number }>();
    for (const { schoolId, type, detail } of events) {
      if (type === "EXPORT" && Number((detail as { rows?: number }).rows ?? 0) < LARGE) continue;
      const g = groups.get(schoolId + type) ?? { schoolId, type, count: 0 };
      g.count++;
      groups.set(schoolId + type, g);
    }
    for (const g of groups.values()) {
      if (g.type === "TWO_STEP_FAILED" && g.count < 3) continue; // a typing mistake
      const mark = { provider: "alert", eventId: `${g.schoolId}:${g.type}:${now.toISOString().slice(0, 13)}` }, { webhookEvent } = this.db.withoutSchool;
      if (await webhookEvent.findFirst({ where: mark })) continue;
      const admins = await this.db.platform.platformAdmin.findMany({ where: { status: "ACTIVE", adminSchools: { some: { schoolId: g.schoolId } } }, select: { email: true } });
      const school = await this.db.platform.school.findUniqueOrThrow({ where: { id: g.schoolId }, select: { name: true } });
      for (const { email } of admins) await this.mailer.deliver({ to: email, subject: `Security: ${school.name}`, text: `${TEXT[g.type]}.\nTimes in the last 30 minutes: ${g.count}\n\nLook in the security portal.` });
      await webhookEvent.createMany({ data: mark, skipDuplicates: true });
    }
  }
}
