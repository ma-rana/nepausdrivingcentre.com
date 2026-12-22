// Status changes are explicit. An illegal change throws; it never silently does nothing.
// Keep these in step with the enums in apps/api/prisma/schema.prisma.

export class IllegalTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Illegal transition: ${from} -> ${to}`);
    this.name = "IllegalTransitionError";
  }
}

export type Transitions<S extends string> = Readonly<Record<S, readonly S[]>>;

export function assertTransition<S extends string>(table: Transitions<S>, from: S, to: S): void {
  if (!table[from].includes(to)) throw new IllegalTransitionError(from, to);
}

export type BookingStatus = "HELD" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "NO_SHOW" | "RELEASED";

// Moving a lesson = a NEW booking (movedFromId -> old one) + the old one CANCELLED, in one transaction.
export const BOOKING_TRANSITIONS: Transitions<BookingStatus> = {
  HELD: ["CONFIRMED", "RELEASED"],
  CONFIRMED: ["COMPLETED", "CANCELLED", "NO_SHOW"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
  RELEASED: [],
};

/** Statuses that occupy the instructor and the car. Must match the exclusion constraints in rules.sql. */
export const OCCUPYING: readonly BookingStatus[] = ["HELD", "CONFIRMED", "COMPLETED", "NO_SHOW"];

export type OrderStatus = "NEW" | "BOOKED" | "COMPLETED" | "CANCELLED" | "REFUNDED";

export const ORDER_TRANSITIONS: Transitions<OrderStatus> = {
  NEW: ["BOOKED", "COMPLETED", "CANCELLED", "REFUNDED"],
  BOOKED: ["COMPLETED", "CANCELLED", "REFUNDED"],
  COMPLETED: ["REFUNDED"],
  CANCELLED: ["REFUNDED"],
  REFUNDED: [],
};
