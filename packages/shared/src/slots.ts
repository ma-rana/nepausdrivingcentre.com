// The one answer to "may this lesson be at this time?" (docs/BOOKING_RULES.md). The list of free times,
// booking and moving all use it, so they cannot disagree. PostgreSQL still has the last word on overlaps.
import { branchTimeToUtc, branchToday, type BranchTimeZone } from "./time";

export interface BookingSettings {
  lessonMinutes: number;
  travelGapMinutes: number; // after each lesson, so two lessons are this far apart
  slotStepMinutes: number; // offered start times: every 15 minutes
  minNoticeHours: number;
  maxAheadDays: number;
  lessonsPerDay: number; // for each instructor
  upcomingPerStudent: number;
}

/** Milliseconds. `to` is not included, so one can start when another ends. */
export interface Span { from: number; to: number }

export interface Diary {
  now: number;
  timeZone: BranchTimeZone;
  settings: BookingSettings;
  hours: ReadonlyMap<string, readonly { startTime: string; endTime: string }[]>; // branch date -> working hours
  instructorAway: readonly Span[];
  instructorBusy: readonly Span[]; // travel gap included
  studentBusy: readonly Span[];
  cars: readonly { id: string; taken: readonly Span[]; away: readonly Span[] }[]; // right gearbox and in use only
  lessonsOn: ReadonlyMap<string, number>; // branch date -> this instructor's lessons
  upcoming: number; // this student's lessons still to come
  studentLicenceEnds: string | null;
  instructorLicenceEnds: string;
  inArea: boolean;
}

export type SlotProblem =
  | "IN_PAST" | "STUDENT_LICENCE" | "INSTRUCTOR_LICENCE" | "NOT_WORKING" | "NO_CAR" | "SLOT_TAKEN"
  | "OUTSIDE_AREA" | "TOO_SOON" | "TOO_FAR" | "DAY_FULL" | "TOO_MANY_BOOKINGS";
/** The owner may pass these with a reason. Never the others. */
export const OVERRIDABLE: ReadonlySet<SlotProblem> = new Set(["OUTSIDE_AREA", "TOO_SOON", "TOO_FAR", "DAY_FULL", "TOO_MANY_BOOKINGS"]);

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const meets = (a: Span, list: readonly Span[]) => list.some((b) => a.from < b.to && b.from < a.to);

export function workingSpans(d: Pick<Diary, "hours" | "timeZone">, date: string): Span[] {
  return (d.hours.get(date) ?? []).flatMap(({ startTime, endTime }) => {
    const from = branchTimeToUtc(date, startTime, d.timeZone), to = branchTimeToUtc(date, endTime, d.timeZone);
    return from && to ? [{ from: from.getTime(), to: to.getTime() }] : [];
  });
}

export const blockedUntil = (startsAt: number, minutes: number, s: BookingSettings) => startsAt + (minutes + s.travelGapMinutes) * MINUTE;

export type SlotAnswer = { ok: true; carId: string; passed: SlotProblem[] } | { ok: false; problem: SlotProblem };

/** `passed` lists the rules an override went past, for the audit log. */
export function checkSlot(d: Diary, startsAt: number, minutes: number, override = false): SlotAnswer {
  const s = d.settings;
  const lesson = { from: startsAt, to: startsAt + minutes * MINUTE };
  const block = { from: startsAt, to: blockedUntil(startsAt, minutes, s) };
  const date = branchToday(d.timeZone, new Date(startsAt));
  const no = (problem: SlotProblem): SlotAnswer => ({ ok: false, problem });

  if (startsAt <= d.now) return no("IN_PAST");
  if (!d.studentLicenceEnds || d.studentLicenceEnds < date) return no("STUDENT_LICENCE");
  if (d.instructorLicenceEnds < date) return no("INSTRUCTOR_LICENCE");
  if (!workingSpans(d, date).some((w) => w.from <= lesson.from && lesson.to <= w.to)) return no("NOT_WORKING");
  if (meets(lesson, d.instructorAway)) return no("NOT_WORKING");
  if (meets(block, d.instructorBusy) || meets(lesson, d.studentBusy)) return no("SLOT_TAKEN");
  const onRoad = d.cars.filter((c) => !meets(lesson, c.away));
  if (onRoad.length === 0) return no("NO_CAR");
  const car = onRoad.find((c) => !meets(block, c.taken));
  if (!car) return no("SLOT_TAKEN");

  const passed: SlotProblem[] = [];
  if (!d.inArea) passed.push("OUTSIDE_AREA");
  if (startsAt - d.now < s.minNoticeHours * HOUR) passed.push("TOO_SOON");
  if (startsAt - d.now > s.maxAheadDays * DAY) passed.push("TOO_FAR");
  if ((d.lessonsOn.get(date) ?? 0) >= s.lessonsPerDay) passed.push("DAY_FULL");
  if (d.upcoming >= s.upcomingPerStudent) passed.push("TOO_MANY_BOOKINGS");
  return passed.length && !override ? no(passed[0]!) : { ok: true, carId: car.id, passed };
}

/** Start times that pass every rule on one branch date. */
export function freeTimes(d: Diary, date: string, minutes: number, override = false): number[] {
  const times: number[] = [];
  for (const w of workingSpans(d, date)) {
    for (let t = w.from; t + minutes * MINUTE <= w.to; t += d.settings.slotStepMinutes * MINUTE) {
      if (checkSlot(d, t, minutes, override).ok) times.push(t);
    }
  }
  return times.sort((a, b) => a - b);
}

/** "2027-03-10" plus days, on the calendar. */
export const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
/** Monday = 1 ... Sunday = 7. */
export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
