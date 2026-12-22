import { describe, expect, it } from "vitest";
import { addDays, branchTimeToUtc, checkSlot, freeTimes, policyText, weekdayOf, type Diary } from "../src";

const zone = "Australia/Melbourne";
const at = (date: string, time: string) => branchTimeToUtc(date, time, zone)!.getTime();
const DAY = "2027-03-10";
const span = (from: string, to: string, day = DAY) => ({ from: at(day, from), to: at(day, to) });
const diary = (more: Partial<Diary> = {}): Diary => ({
  now: at("2027-03-08", "09:00"), timeZone: zone,
  settings: { lessonMinutes: 60, travelGapMinutes: 15, slotStepMinutes: 15, minNoticeHours: 12, maxAheadDays: 56, lessonsPerDay: 7, upcomingPerStudent: 4 },
  hours: new Map([[DAY, [{ startTime: "09:00", endTime: "12:00" }]]]),
  instructorAway: [], instructorBusy: [], studentBusy: [], cars: [{ id: "car", taken: [], away: [] }],
  lessonsOn: new Map(), upcoming: 0, studentLicenceEnds: "2030-01-01", instructorLicenceEnds: "2030-01-01", inArea: true, ...more,
});
const problem = (d: Diary, time = "09:00", day = DAY, override = false) => {
  const r = checkSlot(d, at(day, time), 60, override);
  return r.ok ? null : r.problem;
};
const clock = (list: number[]) => list.map((t) => new Date(t).toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }));

describe("free times", () => {
  it("stay inside working hours; the last lesson ends when work ends", () => {
    expect(clock(freeTimes(diary(), DAY, 60))).toEqual(["09:00", "09:15", "09:30", "09:45", "10:00", "10:15", "10:30", "10:45", "11:00"]);
    expect(freeTimes(diary(), "2027-03-11", 60)).toEqual([]);
  });
  it("keep one 15-minute travel gap between lessons, on either side", () => {
    const busy = diary({ instructorBusy: [span("10:15", "11:30")] }); // a lesson 10:15 to 11:15, then the gap
    expect(clock(freeTimes(busy, DAY, 60))).toEqual(["09:00"]);
    expect(problem(busy, "09:15")).toBe("SLOT_TAKEN");
  });
  it("respect time off, and a car away for service unless another car is free", () => {
    expect(problem(diary({ instructorAway: [span("09:30", "10:00")] }))).toBe("NOT_WORKING");
    const away = { id: "a", taken: [], away: [span("08:00", "17:00")] };
    expect(problem(diary({ cars: [away] }))).toBe("NO_CAR");
    expect(checkSlot(diary({ cars: [away, { id: "b", taken: [], away: [] }] }), at(DAY, "09:00"), 60)).toMatchObject({ ok: true, carId: "b" });
    expect(problem(diary({ cars: [] }))).toBe("NO_CAR");
  });
  it("check both licences on the day of the lesson", () => {
    expect(problem(diary({ studentLicenceEnds: DAY }))).toBeNull();
    expect(problem(diary({ studentLicenceEnds: "2027-03-09" }))).toBe("STUDENT_LICENCE");
    expect(problem(diary({ instructorLicenceEnds: "2027-03-09" }))).toBe("INSTRUCTOR_LICENCE");
  });
  it("exactly 12 hours ahead is allowed, a minute less is not", () => {
    expect(problem(diary({ now: at("2027-03-09", "21:00") }))).toBeNull();
    expect(problem(diary({ now: at("2027-03-09", "21:01") }))).toBe("TOO_SOON");
  });
  it("the owner can pass limits, but never an overlap or closed hours", () => {
    const full = diary({ lessonsOn: new Map([[DAY, 7]]), upcoming: 4, inArea: false });
    expect(problem(full)).toBe("OUTSIDE_AREA");
    expect(checkSlot(full, at(DAY, "09:00"), 60, true)).toMatchObject({ ok: true, passed: ["OUTSIDE_AREA", "DAY_FULL", "TOO_MANY_BOOKINGS"] });
    expect(problem(diary({ instructorBusy: [span("09:00", "10:15")] }), "09:00", DAY, true)).toBe("SLOT_TAKEN");
    expect(problem(diary(), "13:00", DAY, true)).toBe("NOT_WORKING");
    expect(problem(diary({ now: at(DAY, "10:00") }), "09:00", DAY, true)).toBe("IN_PAST");
  });
  it("keep the branch's clock across daylight saving", () => {
    const hours = [{ startTime: "09:00", endTime: "10:00" }]; // the clock goes back on 4 April 2027
    const d = diary({ hours: new Map([["2027-04-03", hours], ["2027-04-04", hours]]) });
    const [before, after] = ["2027-04-03", "2027-04-04"].map((x) => freeTimes(d, x, 60)[0]!);
    expect((after! - before!) / 3_600_000).toBe(25);
  });
  it("knows weekdays and adds days on the calendar", () => {
    expect([weekdayOf("2027-03-07"), weekdayOf("2027-03-08")]).toEqual([7, 1]);
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });
});

describe("the policy in words", () => {
  const p = { freeHours: 24, freeLateChanges: 1, lateChoice: "USE_SESSION", lateFeeCents: null } as const;
  it("says what a late change costs", () => {
    expect(policyText(p)).toBe("Change or cancel for free until 24 hours before the lesson. Your first late change is free. After that, a late change uses the session, unless another student takes the time.");
    expect(policyText({ ...p, freeLateChanges: 0, lateChoice: "CHARGE_FEE", lateFeeCents: 2500 })).toBe("Change or cancel for free until 24 hours before the lesson. A late change costs A$25.00, unless another student takes the time.");
    expect(policyText({ ...p, lateChoice: "CHARGE_FEE" })).toContain("uses the session"); // no fee set yet
  });
});
