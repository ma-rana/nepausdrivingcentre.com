// Credits are MINUTES, kept as an add-only list. The balance is always the sum of the list.
//
//   buy 10 x 60 min    PURCHASE       +600
//   confirm a lesson   BOOKING         -60   (this is "reserved")
//   cancel in time     BOOKING_RETURN  +60
//   complete / no-show                       no new entry: the -60 simply stays ("spent")
//
// A mistake is fixed with a new entry and a reason, never by editing a row.

export type CreditReason =
  | "PURCHASE"
  | "BOOKING"
  | "BOOKING_RETURN"
  | "LOST_TIME" // the instructor was late
  | "ADJUSTMENT" // owner, with a written reason
  | "TRANSFER" // the student moved to another branch
  | "REFUND"
  | "EXPIRY";

export interface CreditLine {
  minutes: number;
}

export function balanceMinutes(entries: readonly CreditLine[]): number {
  return entries.reduce((sum, entry) => {
    if (!Number.isInteger(entry.minutes)) throw new Error("Credit minutes must be whole numbers");
    return sum + entry.minutes;
  }, 0);
}

/**
 * Cents earned after `usedMinutes` of a package. Cumulative, so the last lesson always lands exactly
 * on the price paid: 6 sessions for A$550.00 never loses or invents a cent.
 */
export function earnedCents(priceCents: number, totalMinutes: number, usedMinutes: number): number {
  if (!Number.isInteger(priceCents) || priceCents < 0) throw new Error("Price must be whole cents");
  if (!Number.isInteger(totalMinutes) || totalMinutes <= 0) throw new Error("Package needs minutes");
  if (!Number.isInteger(usedMinutes) || usedMinutes < 0 || usedMinutes > totalMinutes) {
    throw new Error("Used minutes must be between 0 and the package total");
  }
  return Math.floor((priceCents * usedMinutes) / totalMinutes);
}

/** Refund for unused time at the price PAID (the copy on the purchase), never today's price. */
export function unusedRefundCents(price: number, totalMinutes: number, usedMinutes: number): number {
  return price - earnedCents(price, totalMinutes, usedMinutes);
}
