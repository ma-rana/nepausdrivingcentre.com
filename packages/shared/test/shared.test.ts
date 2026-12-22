import { describe, expect, it } from "vitest";
import {
  assertTransition, balanceMinutes, BOOKING_TRANSITIONS, branchTimeToUtc, changeOutcome, earnedCents,
  formatAud, gstIncluded, IllegalTransitionError, parseAud, scopeFor, unusedRefundCents,
  type CancellationPolicy,
} from "../src";

describe("money", () => {
  it("parses and formats whole cents", () => {
    expect(parseAud("A$1,234.5")).toBe(123450);
    expect(formatAud(123450)).toBe("A$1,234.50");
    expect(formatAud(-1000)).toBe("−A$10.00");
    for (const bad of ["", "1.234", "-5", "abc", "1e3"]) expect(() => parseAud(bad)).toThrow();
    expect(() => formatAud(0.5)).toThrow();
  });
  it("finds the GST inside a price", () => expect(gstIncluded(5500)).toBe(500));
});

describe("credits", () => {
  it("balance is the sum of the list", () => {
    expect(balanceMinutes([{ minutes: 600 }, { minutes: -60 }, { minutes: -90 }, { minutes: 60 }])).toBe(510);
  });
  it("earns a package to the exact cent and refunds the rest at the price paid", () => {
    expect(earnedCents(50000, 300, 60)).toBe(10000);
    expect(unusedRefundCents(50000, 300, 120)).toBe(30000);
    expect(earnedCents(55000, 360, 360)).toBe(55000);
    for (let used = 0; used <= 360; used += 60) {
      expect(earnedCents(55000, 360, used) + unusedRefundCents(55000, 360, used)).toBe(55000);
    }
    expect(() => earnedCents(50000, 300, 360)).toThrow();
  });
});

describe("booking states", () => {
  it("allows the real path and refuses jumps", () => {
    assertTransition(BOOKING_TRANSITIONS, "HELD", "CONFIRMED");
    assertTransition(BOOKING_TRANSITIONS, "CONFIRMED", "NO_SHOW");
    expect(() => assertTransition(BOOKING_TRANSITIONS, "HELD", "COMPLETED")).toThrow(IllegalTransitionError);
    expect(() => assertTransition(BOOKING_TRANSITIONS, "RELEASED", "CONFIRMED")).toThrow(IllegalTransitionError);
  });
});

describe("cancellation policy", () => {
  const startsAt = new Date("2027-03-10T01:00:00Z");
  const policy: CancellationPolicy = { freeHours: 24, freeLateChanges: 1, lateChoice: "USE_SESSION", lateFeeCents: null };
  const at = (msBefore: number, extra: object = {}) =>
    changeOutcome({ startsAt, now: new Date(startsAt.getTime() - msBefore), cancelledBy: "STUDENT", lateChangesUsed: 1, policy, ...extra });
  const DAY = 86_400_000;

  it("is free at exactly 24 hours and late one millisecond after", () => {
    expect(at(DAY).kind).toBe("FREE");
    expect(at(DAY - 1).kind).toBe("SESSION_USED");
  });
  it("forgives the first late change", () => {
    expect(at(1000, { lateChangesUsed: 0 })).toMatchObject({ kind: "FREE_LATE", returnCredit: true, countsAsLate: true });
  });
  it("never takes both the session and a fee", () => {
    expect(at(1000, { policy: { ...policy, lateChoice: "CHARGE_FEE", lateFeeCents: 2000 } }))
      .toMatchObject({ kind: "LATE_FEE", returnCredit: true, feeCents: 2000 });
    expect(at(1000, { policy: { ...policy, lateChoice: "CHARGE_FEE" } }))
      .toMatchObject({ kind: "SESSION_USED", returnCredit: false, feeCents: 0 });
  });
  it("always returns the credit when the school cancels", () => {
    expect(at(1000, { cancelledBy: "SCHOOL" })).toMatchObject({ kind: "FREE", returnCredit: true });
  });
});

describe("branch time", () => {
  const utc = (d: string, t: string, z: string) => branchTimeToUtc(d, t, z)?.toISOString() ?? null;
  it("Melbourne moves with daylight saving and Perth does not", () => {
    // Daylight saving ends Sunday 4 April 2027 and starts Sunday 3 October 2027.
    expect(utc("2027-04-03", "09:00", "Australia/Melbourne")).toBe("2027-04-02T22:00:00.000Z");
    expect(utc("2027-04-04", "09:00", "Australia/Melbourne")).toBe("2027-04-03T23:00:00.000Z");
    expect(utc("2027-10-03", "09:00", "Australia/Melbourne")).toBe("2027-10-02T22:00:00.000Z");
    for (const day of ["2027-04-03", "2027-04-04", "2027-10-03"]) {
      expect(utc(day, "09:00", "Australia/Perth")).toBe(new Date(Date.parse(`${day}T01:00:00Z`)).toISOString());
    }
  });
  it("skips the missing hour and uses the first of the repeated hour", () => {
    expect(utc("2027-10-03", "02:30", "Australia/Melbourne")).toBeNull();
    expect(utc("2027-04-04", "02:30", "Australia/Melbourne")).toBe("2027-04-03T15:30:00.000Z");
  });
});

describe("permissions", () => {
  it("instructors never see revenue or change prices", () => {
    expect(scopeFor("INSTRUCTOR", "revenue.view")).toBe("NONE");
    expect(scopeFor("INSTRUCTOR", "settings.change")).toBe("NONE");
    expect(scopeFor("STUDENT", "students.view")).toBe("OWN");
  });
});
