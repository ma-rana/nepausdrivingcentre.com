// Tells the student and the instructor about a lesson. Phones show these texts on a locked screen, so
// they hold a time and nothing private: no names, no address, no reason.
import { Inject, Injectable } from "@nestjs/common";
import { addDays, branchTimeToUtc, branchToday, formatAud, type BranchTimeZone, type ChangeOutcome } from "@lms/shared";
import { Database, type Tx } from "../core/database";
import { Jobs, type ReminderJob } from "../jobs/jobs";
import { nextCard } from "../progress/content";
import { loadSettings, type Settings } from "../school/settings";

const HOUR = 3_600_000;
export interface Lesson { id: string; schoolId: string; type: string; studentId: string; instructorId: string; startsAt: Date }

/** "Wed 30 Dec at 8:00 am", on the branch's clock. */
export function sayWhen(at: Date, timeZone: BranchTimeZone): string {
  const parts = new Intl.DateTimeFormat("en-AU", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(at);
  const p = (type: string) => parts.find((x) => x.type === type)?.value ?? "";
  return `${p("weekday")} ${p("day")} ${p("month")} at ${p("hour")}:${p("minute")} ${p("dayPeriod").toLowerCase()}`;
}
const thing = (l: Lesson) => (l.type === "TEST" ? "Driving test" : "Lesson");
const city = (timeZone: string) => `${timeZone.split("/")[1]} time`;

@Injectable()
export class LessonMessages {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Jobs) private readonly jobs: Jobs) {}

  /** A new or moved lesson: tells both people and plans the reminders. */
  async placed(tx: Tx, l: Lesson, timeZone: BranchTimeZone, s: Settings, movedFrom?: Date): Promise<void> {
    const when = sayWhen(l.startsAt, timeZone);
    if (movedFrom) await this.tell(tx, l, "MOVED", `${thing(l)} moved to ${when}`, `It was on ${sayWhen(movedFrom, timeZone)}. Times are ${city(timeZone)}.`);
    else await this.tell(tx, l, "BOOKED", `${thing(l)} booked: ${when}`, `The time is ${city(timeZone)}. Open the app to see the details.`);
    for (const [kind, hours] of [["FIRST", s.firstReminderHours], ["LAST", s.lastReminderHours]] as const) {
      const at = new Date(l.startsAt.getTime() - hours * HOUR);
      if (hours && at > new Date()) await this.jobs.planReminder(tx, { schoolId: l.schoolId, bookingId: l.id, kind }, at);
    }
  }

  async cancelled(tx: Tx, l: Lesson, timeZone: BranchTimeZone, by: "STUDENT" | "SCHOOL", outcome?: ChangeOutcome): Promise<void> {
    if (l.startsAt <= new Date()) return; // the office is correcting an old lesson
    const cost = !outcome || l.type === "TEST" ? "" : outcome.kind === "SESSION_USED" ? " It was late, so the session is used."
      : outcome.kind === "LATE_FEE" ? ` It was late, so there is a fee of ${formatAud(outcome.feeCents)}. Your session came back.` : " Your session came back.";
    const body = `Cancelled by the ${by === "STUDENT" ? "student" : "school"}.`;
    await this.tell(tx, l, "CANCELLED", `${thing(l)} cancelled: ${sayWhen(l.startsAt, timeZone)}`, body, body + cost);
  }

  /** The school approves each booking: the student waits, and every owner is asked. */
  async asked(tx: Tx, l: Lesson, timeZone: BranchTimeZone): Promise<void> {
    const when = sayWhen(l.startsAt, timeZone), student = await this.studentOf(tx, l);
    const owners = await tx.user.findMany({ where: { schoolId: l.schoolId, role: "OWNER", status: "ACTIVE" }, select: { id: true } });
    await this.send(tx, l, "ASKED", [
      { userId: student, title: `Waiting for the school: ${when}`, body: "The time is kept for you. The school will answer soon." },
      ...owners.map((o) => ({ userId: o.id, title: `A lesson waits for your answer: ${when}`, body: "Open the owner portal to confirm or refuse it." })),
    ]);
  }
  async notConfirmed(tx: Tx, l: Lesson, timeZone: BranchTimeZone, body: string): Promise<void> {
    await this.send(tx, l, "RELEASED", [{ userId: await this.studentOf(tx, l), title: `Lesson not confirmed: ${sayWhen(l.startsAt, timeZone)}`, body: `${body} Your session came back.` }]);
  }

  /** After the lesson. The words of the instructor stay in the app. */
  async feedback(tx: Tx, l: Lesson): Promise<void> {
    await this.send(tx, l, "FEEDBACK", [{ userId: await this.studentOf(tx, l), title: "Your lesson notes are ready", body: "Open the app to see how each skill went and what comes next." }]);
  }
  /** A skipped quiz goes to the phone at 6 pm on the branch's clock, or the next day when it is already late. */
  async planQuiz(tx: Tx, l: Lesson, timeZone: BranchTimeZone, now = new Date()): Promise<void> {
    const today = branchToday(timeZone, now), evening = (d: string) => branchTimeToUtc(d, "18:00", timeZone)!;
    const at = now.getTime() > evening(today).getTime() + 3 * HOUR ? evening(addDays(today, 1)) : evening(today);
    await this.jobs.planReminder(tx, { schoolId: l.schoolId, bookingId: l.id, kind: "QUIZ" }, at > now ? at : now);
  }
  private async quizWaiting(tx: Tx, schoolId: string, bookingId: string): Promise<void> {
    const open = await tx.sessionQuizAnswer.count({ where: { schoolId, answer: null, quiz: { report: { bookingId } } } });
    if (!open) return;
    const l = await tx.booking.findFirstOrThrow({ where: { schoolId, id: bookingId } });
    await this.send(tx, l, "QUIZ", [{ userId: await this.studentOf(tx, l), title: "Quick quiz from your lesson", body: "It takes about 2 minutes. You do not have to do it, and it changes nothing." }]);
  }

  /** Looks at the lesson again: it may have been moved or cancelled since the reminder was planned. */
  async remind({ schoolId, bookingId, kind }: ReminderJob): Promise<void> {
    await this.db.inSchool(schoolId, async (tx) => {
      if (kind === "QUIZ") return this.quizWaiting(tx, schoolId, bookingId);
      const l = await tx.booking.findFirst({ where: { schoolId, id: bookingId, status: "CONFIRMED", startsAt: { gt: new Date() } }, include: { branch: { select: { timeZone: true } }, student: { include: { branch: true } } } });
      if (!l) return;
      const { lastReminderHours } = await loadSettings(tx, schoolId, l.branchId);
      // The worker was stopped for a while: the last reminder is enough.
      if (kind === "FIRST" && lastReminderHours && l.startsAt.getTime() - Date.now() <= lastReminderHours * HOUR) return;
      const card = l.type === "LESSON" ? await nextCard(tx, schoolId, l.student) : null;
      const body = `The time is ${city(l.branch.timeZone)}. Open the app to see the details.`;
      await this.tell(tx, l, `REMINDER_${kind}`, `Reminder: ${thing(l).toLowerCase()} on ${sayWhen(l.startsAt, l.branch.timeZone)}`, body, card && !card.read ? `${body} Please read the short lesson card first: it takes 2 minutes.` : body);
    });
  }

  private async tell(tx: Tx, l: Lesson, type: string, title: string, body: string, forStudent = body): Promise<void> {
    const { schoolId } = l, student = await this.studentOf(tx, l);
    const instructor = await tx.instructor.findFirstOrThrow({ where: { schoolId, id: l.instructorId }, select: { userId: true } });
    await this.send(tx, l, type, [{ userId: student, title, body: forStudent }, { userId: instructor.userId, title, body }], instructor.userId);
  }
  private async studentOf(tx: Tx, l: Lesson): Promise<string> {
    return (await tx.student.findFirstOrThrow({ where: { schoolId: l.schoolId, id: l.studentId }, select: { userId: true } })).userId;
  }
  private async send(tx: Tx, l: Lesson, type: string, list: { userId: string; title: string; body: string }[], instructor?: string): Promise<void> {
    const { schoolId } = l;
    const added = await tx.notification.createManyAndReturn({
      data: list.map((n) => ({ schoolId, type, onceKey: `booking:${l.id}:${type}`, ...n })),
      skipDuplicates: true,
    });
    // An instructor has many lessons a day: their reminders go to the phone only.
    for (const n of added) {
      await this.jobs.sendNotification(tx, { schoolId, notificationId: n.id }, { email: n.userId !== instructor || !type.startsWith("REMINDER") });
    }
  }
}
/** The lesson a message is about, so that a tap can open it. */
export const lessonOf = (onceKey: string): string | null => /^booking:([0-9a-f-]{36}):/.exec(onceKey)?.[1] ?? null;
