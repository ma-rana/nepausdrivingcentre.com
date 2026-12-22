// The approved cancellation policy (docs/BOOKING_RULES.md) as one pure function. The API applies it;
// the app calls the same function to show the result BEFORE the student confirms.

import { formatAud } from "./money";

export type LateChoice = "USE_SESSION" | "CHARGE_FEE" | "NOTHING";

export interface CancellationPolicy {
  freeHours: number; // 24
  freeLateChanges: number; // 1
  lateChoice: LateChoice; // the owner's choice once the free late change is gone
  lateFeeCents: number | null; // as it was when the lesson was BOOKED; null = no fee set
}

export type CancelledBy = "STUDENT" | "SCHOOL"; // SCHOOL = owner, office, instructor or unsafe weather

export interface ChangeInput {
  startsAt: Date;
  now: Date;
  cancelledBy: CancelledBy;
  lateChangesUsed: number; // earlier late changes by this student that were not excused
  policy: CancellationPolicy;
}

export interface ChangeOutcome {
  kind: "FREE" | "FREE_LATE" | "SESSION_USED" | "LATE_FEE";
  returnCredit: boolean;
  feeCents: number;
  countsAsLate: boolean;
}

/** The policy in plain words, shown before a student books. */
export function policyText(p: CancellationPolicy): string {
  const late = p.lateChoice === "NOTHING" ? "Later changes are free too."
    : p.lateChoice === "CHARGE_FEE" && p.lateFeeCents ? `After that, a late change costs ${formatAud(p.lateFeeCents)}, unless another student takes the time.`
    : "After that, a late change uses the session, unless another student takes the time.";
  const first = p.freeLateChanges === 0 ? "" : p.freeLateChanges === 1 ? " Your first late change is free." : ` Your first ${p.freeLateChanges} late changes are free.`;
  return `Change or cancel for free until ${p.freeHours} hours before the lesson.${first} ${first ? late : late.replace("After that, a", "A")}`;
}

const HOUR = 3_600_000;

export function changeOutcome(input: ChangeInput): ChangeOutcome {
  const { startsAt, now, cancelledBy, lateChangesUsed, policy } = input;
  const free: ChangeOutcome = { kind: "FREE", returnCredit: true, feeCents: 0, countsAsLate: false };

  if (cancelledBy === "SCHOOL") return free;
  // Real elapsed time, so daylight saving cannot shift the limit. Exactly 24 hours before is free.
  if (startsAt.getTime() - now.getTime() >= policy.freeHours * HOUR) return free;

  if (lateChangesUsed < policy.freeLateChanges) return { ...free, kind: "FREE_LATE", countsAsLate: true };
  if (policy.lateChoice === "NOTHING") return { ...free, countsAsLate: true };
  // A student never loses the session AND pays a fee for the same lesson.
  if (policy.lateChoice === "CHARGE_FEE" && policy.lateFeeCents) {
    return { kind: "LATE_FEE", returnCredit: true, feeCents: policy.lateFeeCents, countsAsLate: true };
  }
  // No fee set yet: the approved policy applies and the session is used.
  return { kind: "SESSION_USED", returnCredit: false, feeCents: 0, countsAsLate: true };
}
