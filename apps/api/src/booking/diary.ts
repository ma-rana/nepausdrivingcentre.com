// Collects everything checkSlot needs for one student and their instructor.
import { addDays, blockedUntil, OCCUPYING, weekdayOf, branchToday, type Diary, type Span } from "@lms/shared";
import type { Tx } from "../core/database";
import { AppError } from "../core/errors";
import { day, toDate } from "../people/common";
import { loadSettings, type Settings } from "../school/settings";

const span = (from: Date, to: Date): Span => ({ from: from.getTime(), to: to.getTime() });
export interface LoadedDiary extends Diary { settings: Settings; instructorId: string; branchId: string; schoolId: string; studentId: string }

/** The one-day hours for a date if there are any, otherwise the weekly hours. */
export async function workingHours(tx: Tx, schoolId: string, instructorId: string, dates: string[]) {
  const weekly = await tx.instructorHours.findMany({ where: { schoolId, instructorId }, orderBy: { startTime: "asc" } });
  const special = await tx.instructorDay.findMany({ where: { schoolId, instructorId, date: { in: dates.map(toDate) } }, orderBy: { startTime: "asc" } });
  return new Map(dates.map((date) => {
    const rows = special.filter((s) => day(s.date) === date);
    const ranges = rows.length ? rows : weekly.filter((h) => h.weekday === weekdayOf(date));
    return [date, ranges.flatMap(({ startTime, endTime }) => (startTime && endTime ? [{ startTime, endTime }] : []))];
  }));
}

export async function loadDiary(
  tx: Tx, schoolId: string, studentId: string,
  o: { from: string; to: string; pickupId?: string | null; movingId?: string; isNew: boolean },
): Promise<LoadedDiary> {
  const refuse = (code: string, message: string) => new AppError(409, code, message);
  const student = await tx.student.findFirstOrThrow({
    where: { schoolId, id: studentId },
    include: { branch: true, school: { select: { status: true } }, instructor: { include: { user: { select: { status: true } } } } },
  });
  const { branch, instructor } = student;
  if (o.isNew && student.school.status !== "ACTIVE") throw refuse("BOOKING_CLOSED", "Online booking is not available right now. Please call the school.");
  if (branch.status !== "ACTIVE") throw refuse("BOOKING_CLOSED", "This branch is closed. Please call the school.");
  if (student.status !== "ACTIVE") throw refuse("STUDENT_NOT_ACTIVE", "The school must approve this student first");
  if (!instructor || instructor.user.status !== "ACTIVE") throw refuse("NO_INSTRUCTOR", "The school has not chosen an instructor yet");

  let inArea = true;
  if (o.pickupId) {
    const pickup = await tx.address.findFirst({ where: { schoolId, id: o.pickupId, studentId } });
    if (!pickup) throw new AppError(400, "ADDRESS_NOT_FOUND", "Choose one of the student's addresses");
    const areas = await tx.serviceArea.findMany({ where: { schoolId, instructorId: instructor.id } });
    // No list means the instructor goes anywhere.
    inArea = areas.length === 0 || areas.some((a) => a.postcode === pickup.postcode && a.suburb.toLowerCase() === pickup.suburb.toLowerCase());
  }

  // A day wider on both sides than any time zone needs.
  const start = toDate(addDays(o.from, -1)), end = toDate(addDays(o.to, 2)), now = new Date();
  const during = { startsAt: { lt: end }, endsAt: { gt: start } };
  const dates: string[] = [];
  for (let d = o.from; d <= o.to; d = addDays(d, 1)) dates.push(d);
  const others = o.movingId ? { id: { not: o.movingId } } : {};

  const settings = await loadSettings(tx, schoolId, branch.id);
  const cars = await tx.resource.findMany({
    where: { schoolId, instructorId: instructor.id, active: true, transmission: student.transmission }, include: { timeOffs: { where: during } }, orderBy: { id: "asc" },
  });
  const away = await tx.timeOff.findMany({ where: { schoolId, instructorId: instructor.id, ...during } });
  const booked = await tx.booking.findMany({
    where: {
      schoolId, status: { in: [...OCCUPYING] }, ...others, blockedFrom: { lt: end }, blockedTo: { gt: start },
      OR: [{ instructorId: instructor.id }, { studentId }, { resourceId: { in: cars.map((c) => c.id) } }],
    },
  });
  const upcoming = await tx.booking.count({ where: { schoolId, studentId, type: "LESSON", status: { in: ["HELD", "CONFIRMED"] }, startsAt: { gt: now }, ...others } });

  const lessonsOn = new Map<string, number>();
  for (const b of booked) {
    if (b.instructorId !== instructor.id) continue;
    const date = branchToday(branch.timeZone, b.startsAt);
    lessonsOn.set(date, (lessonsOn.get(date) ?? 0) + 1);
  }
  return {
    schoolId, studentId, instructorId: instructor.id, branchId: branch.id, now: now.getTime(), timeZone: branch.timeZone, settings, inArea, upcoming, lessonsOn,
    hours: await workingHours(tx, schoolId, instructor.id, dates),
    instructorAway: away.map((t) => span(t.startsAt, t.endsAt)),
    instructorBusy: booked.filter((b) => b.instructorId === instructor.id).map((b) => span(b.blockedFrom, b.blockedTo)),
    studentBusy: booked.filter((b) => b.studentId === studentId).map((b) => span(b.startsAt, b.endsAt)),
    cars: cars.map((c) => ({
      id: c.id, away: c.timeOffs.map((t) => span(t.startsAt, t.endsAt)),
      taken: booked.filter((b) => b.resourceId === c.id).map((b) => span(b.blockedFrom, b.blockedTo)),
    })),
    studentLicenceEnds: student.licenceExpiresOn && day(student.licenceExpiresOn), instructorLicenceEnds: day(instructor.licenceExpiresOn),
  };
}

export const times = (d: Diary, startsAt: Date, minutes: number) => ({
  startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000),
  blockedFrom: startsAt, blockedTo: new Date(blockedUntil(startsAt.getTime(), minutes, d.settings)),
});
