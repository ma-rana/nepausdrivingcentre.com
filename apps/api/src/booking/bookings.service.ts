import { Inject, Injectable } from "@nestjs/common";
import {
  addDays, assertTransition, BOOKING_TRANSITIONS, branchToday, changeOutcome, checkSlot, freeTimes, ORDER_TRANSITIONS, workingSpans,
  type BookingInput, type BookingStatus, type CancelInput, type ChangeOutcome, type MoveInput, type OrderBooking, type SlotProblem,
} from "@lms/shared";
import type { z } from "zod";
import type { Principal } from "../auth/access";
import { Database, type Tx } from "../core/database";
import { AppError, notAllowed, notFound } from "../core/errors";
import { writeAudit } from "../core/records";
import type { Prisma } from "../generated/prisma/client";
import { Jobs } from "../jobs/jobs";
import { actor, idFrom, instructorReach, studentReach } from "../people/common";
import { currentPolicies } from "../school/policies";
import { loadSettings, policyOf, StoredPolicy } from "../school/settings";
import { giveBack, lockStudent, spend, PAID } from "./credits";
import { LessonMessages } from "./messages";
import { loadDiary, times, workingHours } from "./diary";

const PROBLEM: Record<SlotProblem, string> = {
  IN_PAST: "This time has passed", STUDENT_LICENCE: "The learner licence is not valid on that day",
  INSTRUCTOR_LICENCE: "The instructor is not available on that day", NOT_WORKING: "The instructor is not working then",
  NO_CAR: "No suitable car is available then", SLOT_TAKEN: "That time was just taken",
  OUTSIDE_AREA: "The instructor does not go to this suburb", TOO_SOON: "This is too soon. Please call the school.",
  TOO_FAR: "This is too far ahead", DAY_FULL: "The instructor's day is full", TOO_MANY_BOOKINGS: "The student has the most lessons that can be booked at once",
};

/** PostgreSQL refused an overlap (23P01). */
export const isOverlap = (e: unknown): boolean => {
  for (let x = e as any, n = 0; x && n < 5; x = x.cause ?? x.meta?.driverAdapterError, n++) {
    if (x.code === "23P01" || x.originalCode === "23P01") return true;
  }
  return false;
};

export function bookingReach({ schoolId, userId, scope }: Principal): Prisma.BookingWhereInput {
  if (scope === "ALL") return { schoolId };
  return scope === "ASSIGNED" ? { schoolId, instructor: { userId } } : { schoolId, student: { userId } };
}
type Change = z.output<typeof CancelInput>;
type Loaded = Prisma.BookingGetPayload<{ include: { branch: true } }>;

@Injectable()
export class Bookings {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(LessonMessages) private readonly messages: LessonMessages) {}

  async availability(who: Principal, q: { studentId: string; from?: string; days: number; pickupId?: string; movingId?: string; minutes?: number; override?: string }) {
    return this.db.inSchool(who.schoolId, async (tx) => {
      const student = await tx.student.findFirst({ where: { AND: [studentReach(who), { id: q.studentId }] }, include: { branch: true } });
      if (!student) throw notFound();
      const { timeZone } = student.branch;
      const from = q.from ?? branchToday(timeZone), to = addDays(from, q.days - 1);
      const diary = await loadDiary(tx, who.schoolId, student.id, { ...q, from, to, isNew: !q.movingId });
      const minutes = q.minutes ?? diary.settings.lessonMinutes;
      const override = !!q.override && who.role === "OWNER";
      return {
        timeZone, minutes, policy: policyOf(diary.settings),
        days: [...diary.hours.keys()].map((date) => ({ date, times: freeTimes(diary, date, minutes, override).map((t) => new Date(t).toISOString()) })),
      };
    });
  }

  /** Booked lessons that no longer fit the instructor's hours. They stay until someone moves them. */
  async affected(who: Principal, param: string): Promise<string[]> {
    return this.db.inSchool(who.schoolId, async (tx) => {
      const { schoolId } = who;
      const instructor = await tx.instructor.findFirst({ where: { AND: [instructorReach(who), { id: idFrom(param) }] }, include: { branch: true } });
      if (!instructor) throw notFound();
      const { timeZone } = instructor.branch;
      const lessons = await tx.booking.findMany({ where: { schoolId, instructorId: instructor.id, status: "CONFIRMED", startsAt: { gt: new Date() } }, orderBy: { startsAt: "asc" }, take: 500 });
      const hours = await workingHours(tx, schoolId, instructor.id, [...new Set(lessons.map((l) => branchToday(timeZone, l.startsAt)))]);
      const away = await tx.timeOff.findMany({ where: { schoolId, endsAt: { gt: new Date() }, OR: [{ instructorId: instructor.id }, { resource: { instructorId: instructor.id } }] } });
      return lessons.filter((l) => {
        const [from, to] = [l.startsAt.getTime(), l.endsAt.getTime()];
        const fits = workingSpans({ hours, timeZone }, branchToday(timeZone, l.startsAt)).some((w) => w.from <= from && to <= w.to);
        return !fits || away.some((t) => (t.instructorId || t.resourceId === l.resourceId) && t.startsAt < l.endsAt && t.endsAt > l.startsAt);
      }).map((l) => l.id);
    });
  }

  async book(who: Principal, input: z.output<typeof BookingInput>): Promise<string> {
    if (who.role === "STUDENT" && !input.pickupId) throw new AppError(400, "PICKUP_NEEDED", "Choose where the instructor picks you up");
    if (who.role === "INSTRUCTOR" && !input.reason) throw new AppError(400, "REASON_NEEDED", "Write a reason");
    return this.withNextTimes(who, input, async (tx) => {
      const student = await tx.student.findFirst({ where: { AND: [studentReach(who), { id: input.studentId }] } });
      if (!student) throw notFound();
      await lockStudent(tx, who.schoolId, student.id);
      if (who.role === "STUDENT" && (await currentPolicies(tx, who.schoolId, who.userId)).some((p) => !p.accepted)) {
        throw new AppError(409, "POLICIES_NOT_ACCEPTED", "Please read and accept the school's policies first");
      }
      const id = await this.place(tx, who, { ...input, type: "LESSON", isNew: true });
      await writeAudit(tx, {
        schoolId: who.schoolId, actor: actor(who), action: "booking.made", recordType: "booking", recordId: id,
        after: { studentId: student.id, startsAt: input.startsAt }, reason: input.overrideReason ?? input.reason ?? undefined,
      });
      return id;
    });
  }

  /** A driving test that was sold: it reserves the instructor and the car, and uses no credit. */
  async bookOrder(who: Principal, purchaseId: string, input: z.output<typeof OrderBooking>): Promise<string> {
    return this.db.inSchool(who.schoolId, async (tx) => {
      const { schoolId } = who;
      const found = await tx.purchase.findFirst({ where: { schoolId, id: purchaseId, ...PAID }, include: { product: true } });
      if (!found) throw notFound();
      await lockStudent(tx, schoolId, found.studentId);
      const order = await tx.purchase.findFirstOrThrow({ where: { schoolId, id: purchaseId } });
      if (order.type === "PACKAGE" || !found.product.needsInstructor) throw new AppError(409, "NOT_BOOKABLE", "This item does not reserve an instructor");
      this.allowed(ORDER_TRANSITIONS, order.orderStatus, "BOOKED");
      const id = await this.place(tx, who, { ...input, studentId: order.studentId, type: "TEST", purchaseId, isNew: true });
      await tx.purchase.updateMany({ where: { schoolId, id: purchaseId }, data: { orderStatus: "BOOKED", orderDetails: { testCentre: input.testCentre } } });
      await writeAudit(tx, {
        schoolId, actor: actor(who), action: "order.booked", recordType: "purchase", recordId: purchaseId, before: { status: order.orderStatus },
        after: { status: "BOOKED", bookingId: id, startsAt: input.startsAt }, reason: input.overrideReason ?? undefined,
      });
      return id;
    }).catch((e) => { throw isOverlap(e) ? this.taken() : e; });
  }

  async finishOrder(who: Principal, purchaseId: string, status: "COMPLETED" | "CANCELLED", reason: string | null): Promise<void> {
    if (status === "CANCELLED" && !reason) throw new AppError(400, "REASON_NEEDED", "Write a reason");
    await this.db.inSchool(who.schoolId, async (tx) => {
      const { schoolId } = who;
      const found = await tx.purchase.findFirst({ where: { schoolId, id: purchaseId, type: { not: "PACKAGE" }, ...PAID } });
      if (!found) throw notFound();
      await lockStudent(tx, schoolId, found.studentId);
      const order = await tx.purchase.findFirstOrThrow({ where: { schoolId, id: purchaseId } });
      this.allowed(ORDER_TRANSITIONS, order.orderStatus, status);
      const booking = await tx.booking.findFirst({ where: { schoolId, purchaseId, status: "CONFIRMED" }, include: { branch: true } });
      if (booking) {
        if (status === "COMPLETED" && booking.startsAt > new Date()) throw new AppError(409, "NOT_STARTED", "This has not started yet");
        await this.setStatus(tx, booking, status, status === "CANCELLED" ? { cancelledAt: new Date(), cancelledBy: "SCHOOL", cancelReason: reason } : {});
        if (status === "CANCELLED") await this.messages.cancelled(tx, booking, booking.branch.timeZone, "SCHOOL");
      }
      await tx.purchase.updateMany({ where: { schoolId, id: purchaseId }, data: { orderStatus: status } });
      await writeAudit(tx, {
        schoolId, actor: actor(who), action: "order.status", recordType: "purchase", recordId: purchaseId,
        before: { status: order.orderStatus }, after: { status }, reason: reason ?? undefined,
      });
    });
  }

  /** What a change would cost now. Shown before the person confirms. */
  async preview(who: Principal, param: string, by?: "STUDENT" | "SCHOOL"): Promise<ChangeOutcome> {
    return this.db.inSchool(who.schoolId, async (tx) => this.outcome(tx, who, await this.find(tx, who, param), { by, excuse: false }));
  }

  async cancel(who: Principal, param: string, input: Change): Promise<void> {
    await this.db.inSchool(who.schoolId, async (tx) => {
      const booking = await this.findLocked(tx, who, param);
      if (booking.status === "HELD") {
        if (who.role !== "STUDENT" && !input.reason) throw new AppError(400, "REASON_NEEDED", "Write a reason");
        return this.release(tx, who, booking, input.reason, who.role === "STUDENT" ? null : "The school could not confirm this time.");
      }
      if (booking.type === "TEST") throw new AppError(409, "USE_ORDER", "Cancel the driving test order instead");
      const { cancelledBy, outcome } = await this.end(tx, who, booking, input, "booking.cancelled");
      await this.messages.cancelled(tx, booking, booking.branch.timeZone, cancelledBy, outcome);
    });
  }

  /** The school says yes to a lesson that a student asked for. */
  async approve(who: Principal, param: string): Promise<void> {
    await this.db.inSchool(who.schoolId, async (tx) => {
      const booking = await this.findLocked(tx, who, param);
      if (booking.status !== "HELD" || booking.holdReason !== "APPROVAL" || booking.heldUntil! <= new Date()) {
        throw new AppError(409, "STATUS_NOT_POSSIBLE", "This has already been changed. Please look again.");
      }
      await this.setStatus(tx, booking, "CONFIRMED", { heldUntil: null, holdReason: null });
      await this.messages.placed(tx, booking, booking.branch.timeZone, await loadSettings(tx, who.schoolId, booking.branchId));
      await this.freeRetaken(tx, booking);
      await writeAudit(tx, { schoolId: who.schoolId, actor: actor(who), action: "booking.approved", recordType: "booking", recordId: booking.id });
    });
  }

  /** Nobody confirmed it in time. Called by the worker. */
  async releaseEnded(schoolId: string, { id, studentId }: { id: string; studentId: string }): Promise<void> {
    await this.db.inSchool(schoolId, async (tx) => {
      await lockStudent(tx, schoolId, studentId);
      const booking = await tx.booking.findFirst({ where: { schoolId, id, status: "HELD", heldUntil: { lte: new Date() } }, include: { branch: true } });
      if (booking) await this.release(tx, null, booking, null, booking.holdReason === "APPROVAL" ? "The school did not answer in time." : "It was not paid in time.");
    });
  }

  /** The new lesson and the end of the old one are saved together, or not at all. */
  async move(who: Principal, param: string, input: z.output<typeof MoveInput>): Promise<string> {
    const studentId = await this.db.inSchool(who.schoolId, async (tx) => (await this.find(tx, who, param)).studentId);
    return this.withNextTimes(who, { ...input, studentId, movingId: param }, async (tx) => {
      const old = await this.findLocked(tx, who, param);
      if (old.type === "TEST" && who.role !== "OWNER") throw notAllowed();
      await this.end(tx, who, old, input, "booking.moved");
      const id = await this.place(tx, who, {
        ...input, pickupId: input.pickupId ?? old.pickupId, studentId: old.studentId, type: old.type, purchaseId: old.purchaseId,
        minutes: Math.round((old.endsAt.getTime() - old.startsAt.getTime()) / 60_000), movedFromId: old.id, movedFrom: old.startsAt, isNew: false,
      });
      await writeAudit(tx, {
        schoolId: who.schoolId, actor: actor(who), action: "booking.made", recordType: "booking", recordId: id,
        after: { studentId: old.studentId, startsAt: input.startsAt, movedFromId: old.id }, reason: input.overrideReason ?? input.reason ?? undefined,
      });
      return id;
    });
  }

  /** The session stays used. */
  async noShow(who: Principal, param: string): Promise<void> {
    await this.db.inSchool(who.schoolId, async (tx) => {
      const booking = await this.findLocked(tx, who, param);
      const { noShowMinutes } = await loadSettings(tx, who.schoolId, booking.branchId);
      if (Date.now() < booking.startsAt.getTime() + noShowMinutes * 60_000) {
        throw new AppError(409, "TOO_EARLY", `Wait ${noShowMinutes} minutes after the start`);
      }
      if (booking.type === "TEST") throw new AppError(409, "USE_ORDER", "Change the driving test order instead");
      await this.setStatus(tx, booking, "NO_SHOW");
      await writeAudit(tx, { schoolId: who.schoolId, actor: actor(who), action: "booking.no_show", recordType: "booking", recordId: booking.id });
    });
  }

  /** `lostMinutes`: the instructor was late, and the time goes back to the student. */
  /** `also` runs in the same transaction, for the lesson report. */
  async complete(who: Principal, param: string, lostMinutes: number, also?: (tx: Tx, booking: Loaded) => Promise<void>): Promise<void> {
    await this.db.inSchool(who.schoolId, async (tx) => {
      const { schoolId } = who;
      const booking = await this.findLocked(tx, who, param);
      if (booking.type === "TEST") throw new AppError(409, "USE_ORDER", "Change the driving test order instead");
      if (booking.startsAt > new Date()) throw new AppError(409, "NOT_STARTED", "This has not started yet");
      if (lostMinutes > booking.minutes) throw new AppError(400, "TOO_MANY_MINUTES", "That is longer than the lesson");
      await this.setStatus(tx, booking, "COMPLETED");
      if (lostMinutes) {
        const used = await tx.creditEntry.findFirst({ where: { schoolId, bookingId: booking.id, reason: "BOOKING" }, orderBy: { id: "desc" } });
        await tx.creditEntry.create({
          data: {
            schoolId, studentId: booking.studentId, branchId: booking.branchId, bookingId: booking.id, purchaseId: used?.purchaseId, minutes: lostMinutes,
            reason: "LOST_TIME", createdById: who.userId, onceKey: `lost:${booking.id}`,
          },
        });
      }
      await writeAudit(tx, { schoolId, actor: actor(who), action: "booking.completed", recordType: "booking", recordId: booking.id, after: { lostMinutes } });
      await also?.(tx, booking);
    });
  }

  // --- The parts ---

  private async find(tx: Tx, who: Principal, param: string): Promise<Loaded> {
    const booking = await tx.booking.findFirst({ where: { AND: [bookingReach(who), { id: idFrom(param) }] }, include: { branch: true } });
    if (!booking) throw notFound();
    return booking;
  }
  private async findLocked(tx: Tx, who: Principal, param: string): Promise<Loaded> {
    await lockStudent(tx, who.schoolId, (await this.find(tx, who, param)).studentId);
    return this.find(tx, who, param); // read again: it may have changed while we waited
  }

  private allowed<S extends string>(table: Parameters<typeof assertTransition<S>>[0], from: S, to: S): void {
    try {
      assertTransition(table, from, to);
    } catch {
      throw new AppError(409, "STATUS_NOT_POSSIBLE", "This has already been changed. Please look again.");
    }
  }
  private async setStatus(tx: Tx, booking: { schoolId: string; id: string; status: BookingStatus }, status: BookingStatus, data: Prisma.BookingUpdateManyMutationInput = {}) {
    this.allowed(BOOKING_TRANSITIONS, booking.status, status);
    const { count } = await tx.booking.updateMany({ where: { schoolId: booking.schoolId, id: booking.id, status: booking.status }, data: { ...data, status } });
    if (count !== 1) throw new AppError(409, "STATUS_NOT_POSSIBLE", "This has already been changed. Please look again.");
  }

  /** The student leaves: every lesson that is still ahead ends, for free. The student must be locked. */
  async endAll(tx: Tx, who: Principal, studentId: string): Promise<void> {
    const { schoolId } = who;
    const ahead = await tx.booking.findMany({ where: { schoolId, studentId, status: { in: ["HELD", "CONFIRMED"] }, startsAt: { gt: new Date() } }, include: { branch: true } });
    for (const b of ahead) {
      if (b.status === "HELD") { await this.release(tx, who, b, null, null); continue; }
      await this.setStatus(tx, b, "CANCELLED", { cancelledAt: new Date(), cancelledBy: "STUDENT" });
      await giveBack(tx, b, who.userId);
      if (b.purchaseId && b.type === "TEST") {
        const order = await tx.purchase.findFirstOrThrow({ where: { schoolId, id: b.purchaseId } });
        this.allowed(ORDER_TRANSITIONS, order.orderStatus, "CANCELLED");
        await tx.purchase.updateMany({ where: { schoolId, id: order.id }, data: { orderStatus: "CANCELLED" } });
      }
      await this.messages.cancelled(tx, b, b.branch.timeZone, "STUDENT");
      await writeAudit(tx, { schoolId, actor: actor(who), action: "booking.cancelled", recordType: "booking", recordId: b.id, before: { status: "CONFIRMED" }, after: { status: "CANCELLED", accountDeleted: true } });
    }
  }

  /** Ends a lesson that was never confirmed. It is always free. `message` is null when the student did it. */
  private async release(tx: Tx, who: Principal | null, booking: Loaded, reason: string | null, message: string | null): Promise<void> {
    const { schoolId } = booking;
    await this.setStatus(tx, booking, "RELEASED", {
      heldUntil: null, holdReason: null, cancelledAt: new Date(), cancelReason: reason, cancelledBy: who?.role === "STUDENT" ? "STUDENT" : "SCHOOL",
    });
    await giveBack(tx, booking, who?.userId ?? null);
    if (message) await this.messages.notConfirmed(tx, booking, booking.branch.timeZone, message);
    await writeAudit(tx, { schoolId, actor: who ? actor(who) : { type: "SYSTEM" }, action: "booking.released", recordType: "booking", recordId: booking.id, reason: reason ?? undefined });
  }

  private async outcome(tx: Tx, who: Principal, booking: Loaded, change: Pick<Change, "by" | "excuse">): Promise<ChangeOutcome> {
    if (booking.status === "HELD") return { kind: "FREE", returnCredit: true, feeCents: 0, countsAsLate: false };
    this.allowed(BOOKING_TRANSITIONS, booking.status, "CANCELLED");
    if (who.role !== "OWNER" && (change.excuse || (change.by && change.by !== (who.role === "STUDENT" ? "STUDENT" : "SCHOOL")))) throw notAllowed();
    const cancelledBy = who.role === "STUDENT" ? "STUDENT" : who.role === "INSTRUCTOR" ? "SCHOOL" : change.by;
    if (!cancelledBy) throw new AppError(400, "WHO_ASKED", "Choose who asked for the change");
    const now = new Date();
    if (who.role !== "OWNER" && booking.startsAt <= now) throw new AppError(409, "ALREADY_STARTED", "This lesson has started. Please call the school.");
    const lateChangesUsed = await tx.booking.count({ where: { schoolId: who.schoolId, studentId: booking.studentId, countsAsLate: true } });
    return changeOutcome({
      startsAt: booking.startsAt, now, lateChangesUsed, policy: StoredPolicy.parse(booking.policy),
      // A test uses no session, and sick or emergency costs nothing: both are free.
      cancelledBy: change.excuse || booking.type === "TEST" ? "SCHOOL" : cancelledBy,
    });
  }

  /** Ends a confirmed lesson with exactly the result the person was shown. */
  private async end(tx: Tx, who: Principal, booking: Loaded, input: Change, action: string): Promise<{ cancelledBy: "STUDENT" | "SCHOOL"; outcome: ChangeOutcome }> {
    const { schoolId } = who;
    if ((who.role === "INSTRUCTOR" || input.excuse || (who.role === "OWNER" && input.by === "SCHOOL")) && !input.reason) {
      throw new AppError(400, "REASON_NEEDED", "Write a reason");
    }
    const outcome = await this.outcome(tx, who, booking, input);
    if (outcome.kind !== input.expected) throw new AppError(409, "POLICY_RESULT_CHANGED", "The result of this change is different now. Please check it again.", outcome);
    const cancelledBy = who.role === "STUDENT" || input.by === "STUDENT" ? "STUDENT" : "SCHOOL";
    await this.setStatus(tx, booking, "CANCELLED", { cancelledAt: new Date(), cancelledBy, cancelReason: input.reason, countsAsLate: outcome.countsAsLate });
    if (outcome.returnCredit) await giveBack(tx, booking, who.userId);
    if (outcome.feeCents) await tx.lateFee.create({ data: { schoolId, bookingId: booking.id, amountCents: outcome.feeCents } });
    await writeAudit(tx, {
      schoolId, actor: actor(who), action, recordType: "booking", recordId: booking.id, before: { status: booking.status },
      after: { status: "CANCELLED", cancelledBy, kind: outcome.kind, feeCents: outcome.feeCents, excused: input.excuse }, reason: input.reason ?? undefined,
    });
    return { cancelledBy, outcome };
  }

  /** Checks every rule again and saves the booking with its credit. The student must be locked. */
  private async place(tx: Tx, who: Principal, input: {
    studentId: string; startsAt: string; pickupId: string | null; overrideReason: string | null; type: "LESSON" | "TEST";
    minutes?: number; purchaseId?: string | null; movedFromId?: string; movedFrom?: Date; isNew: boolean;
  }): Promise<string> {
    const { schoolId } = who;
    if (input.overrideReason && who.role !== "OWNER") throw notAllowed();
    const student = await tx.student.findFirstOrThrow({ where: { schoolId, id: input.studentId }, include: { branch: true } });
    // Two students of one instructor wait for each other here, so the daily number holds too.
    if (student.instructorId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`diary:${student.instructorId}`}, 0))`;
    const startsAt = new Date(input.startsAt), date = branchToday(student.branch.timeZone, startsAt);
    const diary = await loadDiary(tx, schoolId, student.id, { from: date, to: date, pickupId: input.pickupId, isNew: input.isNew });
    const length = input.minutes ?? diary.settings.lessonMinutes;
    const slot = checkSlot(diary, startsAt.getTime(), length, !!input.overrideReason);
    if (!slot.ok) throw slot.problem === "SLOT_TAKEN" ? this.taken() : new AppError(409, slot.problem, PROBLEM[slot.problem]);
    const minutes = input.type === "LESSON" ? length : 0;
    const hold = who.role === "STUDENT" && input.isNew && diary.settings.approveBookings;
    const booking = await tx.booking.create({
      data: {
        ...(hold ? { holdReason: "APPROVAL" as const, heldUntil: new Date(Math.min(Date.now() + diary.settings.approvalHours * 3_600_000, startsAt.getTime())) } : {}),
        schoolId, type: input.type, studentId: student.id, branchId: diary.branchId, instructorId: diary.instructorId, resourceId: slot.carId, status: hold ? "HELD" : "CONFIRMED",
        pickupId: input.pickupId, purchaseId: input.purchaseId ?? null, movedFromId: input.movedFromId ?? null, minutes,
        ...times(diary, startsAt, length), policy: policyOf(diary.settings),
      },
    });
    if (minutes) {
      await spend(tx, { schoolId, studentId: student.id, branchId: diary.branchId }, minutes, startsAt, {
        reason: "BOOKING", bookingId: booking.id, onceKey: `booking:${booking.id}`, createdById: who.userId,
      });
    }
    if (hold) {
      await this.messages.asked(tx, booking, student.branch.timeZone);
      return booking.id; // "someone took the late time" counts only once it is confirmed
    }
    await this.messages.placed(tx, booking, student.branch.timeZone, diary.settings, input.movedFrom);
    await this.freeRetaken(tx, booking);
    return booking.id;
  }

  /** Someone took a time that another student cancelled late: that student loses nothing after all. */
  private async freeRetaken(tx: Tx, taken: { id: string; schoolId: string; studentId: string; instructorId: string; startsAt: Date; endsAt: Date }): Promise<void> {
    const { schoolId } = taken;
    const lost = await tx.booking.findMany({
      where: {
        schoolId, instructorId: taken.instructorId, studentId: { not: taken.studentId }, status: "CANCELLED", cancelledBy: "STUDENT", countsAsLate: true,
        startsAt: { lt: taken.endsAt }, endsAt: { gt: taken.startsAt },
      },
      include: { lateFee: { include: { payments: { where: { status: "SUCCEEDED" } } } } },
    });
    for (const old of lost) {
      const returned = await giveBack(tx, old, null);
      const fee = old.lateFee && !old.lateFee.waivedAt ? old.lateFee : null;
      if (!returned && !fee) continue; // it cost nothing in the first place
      if (fee?.payments.length) {
        // Money already paid is never moved by itself. The owner is told.
        const owners = await tx.user.findMany({ where: { schoolId, role: "OWNER", status: "ACTIVE" }, select: { id: true } });
        const added = await tx.notification.createManyAndReturn({
          data: owners.map((o) => ({
            schoolId, userId: o.id, type: "LATE_FEE_REFUND", title: "A late fee may need to go back",
            body: "Another student took a time that was cancelled late, and the late fee was already paid. Open the lesson in the owner portal to see it.", onceKey: `fee-retaken:${old.id}`,
          })),
          skipDuplicates: true,
        });
        for (const n of added) await this.jobs.sendNotification(tx, { schoolId, notificationId: n.id });
        continue;
      }
      if (fee) await tx.lateFee.updateMany({ where: { schoolId, id: fee.id }, data: { waivedAt: new Date(), waivedReason: "Another student took the time" } });
      await tx.booking.updateMany({ where: { schoolId, id: old.id }, data: { countsAsLate: false } });
      await writeAudit(tx, {
        schoolId, actor: { type: "SYSTEM" }, action: "booking.time_retaken", recordType: "booking", recordId: old.id, after: { takenBy: taken.id, creditReturned: returned, feeWaived: !!fee },
      });
    }
  }

  private taken = (next: string[] = []) => new AppError(409, "SLOT_TAKEN", PROBLEM.SLOT_TAKEN, { next });

  private async withNextTimes(who: Principal, q: { studentId: string; startsAt: string; pickupId: string | null; movingId?: string }, work: (tx: Tx) => Promise<string>) {
    try {
      return await this.db.inSchool(who.schoolId, work);
    } catch (e) {
      if (!isOverlap(e) && !(e instanceof AppError && e.code === "SLOT_TAKEN")) throw e;
      const from = q.startsAt.slice(0, 10); // close enough: the search covers two weeks
      const { days } = await this.availability(who, { studentId: q.studentId, from, days: 14, pickupId: q.pickupId ?? undefined, movingId: q.movingId });
      throw this.taken(days.flatMap((d) => d.times).slice(0, 5));
    }
  }
}
