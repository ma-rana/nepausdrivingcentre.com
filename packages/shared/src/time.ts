// Store UTC. Show and calculate working hours in the BRANCH time zone.
// Australia/Perth has no daylight saving; Australia/Melbourne does.

export type BranchTimeZone = "Australia/Perth" | "Australia/Melbourne" | (string & {});

const formats = new Map<string, Intl.DateTimeFormat>();

function wallClockAsUtc(at: number, timeZone: string): number {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-AU", {
      timeZone, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    formats.set(timeZone, format);
  }
  const p = Object.fromEntries(format.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}

/**
 * Branch wall-clock time ("2027-04-04", "09:00") -> the UTC instant.
 * Returns null for a time that does not exist (the hour skipped when daylight saving starts), so a
 * slot is never offered there. For the repeated hour it returns the first occurrence.
 */
export function branchTimeToUtc(date: string, time: string, timeZone: BranchTimeZone): Date | null {
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(wall)) throw new Error(`Invalid date or time: ${date} ${time}`);
  const day = 86_400_000;
  const candidates = [wall - day, wall + day]
    .map((near) => wall - (wallClockAsUtc(near, timeZone) - near))
    .filter((utc) => wallClockAsUtc(utc, timeZone) === wall);
  return candidates.length ? new Date(Math.min(...candidates)) : null;
}

/** Today's date on the branch's clock: "2027-03-10". */
export function branchToday(timeZone: BranchTimeZone, now: Date = new Date()): string {
  return new Date(wallClockAsUtc(now.getTime(), timeZone)).toISOString().slice(0, 10);
}

/** Whole days from one date to another. */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
