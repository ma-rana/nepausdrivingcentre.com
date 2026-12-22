// Warns owners 60 and 14 days before an instructor's licence, or a car's registration or insurance, ends.
import { Inject, Injectable } from "@nestjs/common";
import { branchToday, daysBetween } from "@lms/shared";
import { Database, type Tx } from "../core/database";
import { Jobs } from "../jobs/jobs";
import { day } from "./common";

const TEXT = { INSTRUCTOR_LICENCE: "instructor licence", CAR_REGISTRATION: "car registration", CAR_INSURANCE: "car insurance" } as const;
interface Expiry { kind: keyof typeof TEXT; recordId: string; instructorId: string; label: string; expiresOn: string; timeZone: string }

/** Everything that ends within 60 days or has already ended, soonest first. */
export async function expiring(tx: Tx, schoolId: string): Promise<Expiry[]> {
  const before = { lte: new Date(Date.now() + 61 * 86_400_000) };
  const instructors = await tx.instructor.findMany({
    where: { schoolId, user: { status: "ACTIVE" } },
    include: { user: { select: { name: true } }, branch: { select: { timeZone: true } }, resources: { where: { active: true, OR: [{ registrationExpiresOn: before }, { insuranceExpiresOn: before }] } } },
  });
  const all = instructors.flatMap((i) => {
    const { timeZone } = i.branch;
    const of = (kind: Expiry["kind"], recordId: string, label: string, date: Date | null) =>
      date ? [{ kind, recordId, label, instructorId: i.id, expiresOn: day(date), timeZone }] : [];
    return [
      ...of("INSTRUCTOR_LICENCE", i.id, i.user.name, i.licenceExpiresOn),
      ...i.resources.flatMap((r) => [
        ...of("CAR_REGISTRATION", r.id, r.name, r.registrationExpiresOn), ...of("CAR_INSURANCE", r.id, r.name, r.insuranceExpiresOn),
      ]),
    ];
  });
  return all.filter((e) => daysBetween(branchToday(e.timeZone), e.expiresOn) <= 60).sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
}

@Injectable()
export class ExpiryWarnings {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Jobs) private readonly jobs: Jobs) {}

  /** Runs daily. A missed day is caught up the next day, and nothing is sent twice. */
  async run(): Promise<void> {
    const schools = await this.db.platform.school.findMany({ where: { status: { not: "CLOSED" } }, select: { id: true } });
    for (const { id } of schools) await this.runFor(id);
  }

  async runFor(schoolId: string): Promise<void> {
    await this.db.inSchool(schoolId, async (tx) => {
      const owners = await tx.user.findMany({ where: { schoolId, role: "OWNER", status: "ACTIVE" }, select: { id: true } });
      for (const e of await expiring(tx, schoolId)) {
        const days = daysBetween(branchToday(e.timeZone), e.expiresOn);
        const stage = days < 0 ? "ended" : days <= 14 ? "14" : "60";
        const title = days < 0 ? `${e.label}: ${TEXT[e.kind]} has ended` : `${e.label}: ${TEXT[e.kind]} ends in ${days} days`;
        const body = `It ends on ${e.expiresOn}. Update the date in the owner portal once it is renewed.`;
        for (const owner of owners) {
          const added = await tx.notification.createManyAndReturn({
            data: { schoolId, userId: owner.id, type: "EXPIRY", title, body, onceKey: `expiry:${e.kind}:${e.recordId}:${e.expiresOn}:${stage}` },
            skipDuplicates: true,
          });
          for (const n of added) await this.jobs.sendNotification(tx, { schoolId, notificationId: n.id });
        }
      }
    });
  }
}
