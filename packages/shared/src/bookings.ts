// Phase 3 shapes: packages, credits, lessons.
import { z } from "zod";
import { DateOnly } from "./people";

const text = (max: number) => z.string().trim().min(1).max(max);
const reason = text(300);
const instant = z.iso.datetime();
export const ProductType = z.enum(["PACKAGE", "SERVICE", "ADD_ON"]);
export const ManualMethod = z.enum(["CASH", "BANK_TRANSFER"]);
const OrderState = z.enum(["NEW", "BOOKED", "COMPLETED", "CANCELLED", "REFUNDED"]);

// --- What the school sells ---
const productShape = {
  name: text(80), description: z.string().trim().max(1000),
  priceCents: z.number().int().min(0).max(10_000_000), minutes: z.number().int().positive().max(100_000).nullable(),
  expiryDays: z.number().int().positive().max(3650).nullable(), needsInstructor: z.boolean(), visible: z.boolean(),
};
export const ProductInput = z.strictObject(productShape);
const minutesFit = (p: { type: string; minutes: number | null }) => (p.type === "PACKAGE") === (p.minutes !== null);
export const ProductCreate = z.strictObject({ ...productShape, type: ProductType, branchId: z.uuid() })
  .refine(minutesFit, { path: ["minutes"], message: "A package needs its lesson time. Other items have none." });
export const Product = z.object({ ...productShape, id: z.uuid(), type: ProductType, branchId: z.uuid() });
export const ProductList = z.object({ items: z.array(Product) });

// --- Sales and credit ---
/** `id` is made by the form, so pressing the button twice records one sale. */
export const SaleInput = z.strictObject({
  id: z.uuid(), studentId: z.uuid(), productId: z.uuid(), priceCents: z.number().int().min(0), // the price on the screen
  method: ManualMethod, paidOn: DateOnly,
});
export const CreditAdjust = z.strictObject({
  id: z.uuid(), studentId: z.uuid(), minutes: z.number().int().min(-100_000).max(100_000).refine((m) => m !== 0, "Enter the minutes"), reason,
});
export const OrderBooking = z.strictObject({
  startsAt: instant, minutes: z.number().int().min(15).max(480), testCentre: text(100), pickupId: z.uuid().nullable().default(null),
  overrideReason: reason.nullable().default(null),
});
export const OrderStatusChange = z.strictObject({ status: z.enum(["COMPLETED", "CANCELLED"]), reason: reason.nullable().default(null) });
export const LateFeePayment = z.strictObject({ method: ManualMethod, paidOn: DateOnly });
export const Reason = z.strictObject({ reason });

export const Account = z.object({
  balanceMinutes: z.number().int(), lessonMinutes: z.number().int(),
  packages: z.array(z.object({ name: z.string(), minutes: z.number().int(), expiresAt: instant.nullable() })),
  purchases: z.array(z.object({
    id: z.uuid(), name: z.string(), type: ProductType, priceCents: z.number().int(), minutes: z.number().nullable(), needsInstructor: z.boolean(),
    boughtAt: instant, orderStatus: OrderState, bookingId: z.uuid().nullable(), testAt: instant.nullable(),
  })),
  entries: z.array(z.object({ id: z.uuid(), at: instant, minutes: z.number().int(), reason: z.string(), note: z.string().nullable() })),
  lateFees: z.array(z.object({ id: z.uuid(), bookingId: z.uuid(), amountCents: z.number().int(), state: z.enum(["OPEN", "PAID", "WAIVED"]) })),
  timeZone: z.string(),
  /** The student can pay by card now. */
  cardPayments: z.boolean(),
});

// --- Lessons ---
export const AvailabilityQuery = z.strictObject({
  studentId: z.uuid(), from: DateOnly.optional(), days: z.coerce.number().int().min(1).max(14).default(7),
  pickupId: z.uuid().optional(), movingId: z.uuid().optional(), minutes: z.coerce.number().int().min(15).max(480).optional(),
  override: z.enum(["1"]).optional(),
});
export const Availability = z.object({
  timeZone: z.string(), minutes: z.number(),
  policy: z.object({ freeHours: z.number(), freeLateChanges: z.number(), lateChoice: z.enum(["USE_SESSION", "CHARGE_FEE", "NOTHING"]), lateFeeCents: z.number().nullable() }),
  days: z.array(z.object({ date: DateOnly, times: z.array(instant) })),
});
export const BookingInput = z.strictObject({
  studentId: z.uuid(), startsAt: instant, pickupId: z.uuid().nullable().default(null),
  /** Owner only: go past notice, area and number limits. */
  overrideReason: reason.nullable().default(null),
  /** Instructors must say why they book or change a student's lesson. */
  reason: reason.nullable().default(null),
});
export const OutcomeKind = z.enum(["FREE", "FREE_LATE", "SESSION_USED", "LATE_FEE"]);
export const ChangeOutcomeView = z.object({ kind: OutcomeKind, returnCredit: z.boolean(), feeCents: z.number().int(), countsAsLate: z.boolean() });
const change = {
  /** The result the person was shown. If it is different now, they are asked again. */
  expected: OutcomeKind,
  /** Only the office chooses: did the student ask, or is it the school's own change? */
  by: z.enum(["STUDENT", "SCHOOL"]).optional(),
  /** Owner only: sick or emergency, so nothing is taken. */
  excuse: z.boolean().default(false),
  reason: reason.nullable().default(null),
};
export const PreviewQuery = z.strictObject({ by: z.enum(["STUDENT", "SCHOOL"]).optional() });
export const CancelInput = z.strictObject(change);
export const MoveInput = z.strictObject({ ...change, startsAt: instant, pickupId: z.uuid().nullable().default(null), overrideReason: reason.nullable().default(null) });
export const CompleteInput = z.strictObject({ lostMinutes: z.number().int().min(0).max(480).default(0) });

export const CalendarQuery = z.strictObject({ from: DateOnly.optional(), days: z.coerce.number().int().min(1).max(7).default(7), instructorId: z.uuid().optional() });
export const BookingView = z.object({
  id: z.uuid(), type: z.enum(["LESSON", "TEST"]), status: z.enum(["HELD", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW", "RELEASED"]),
  startsAt: instant, endsAt: instant, date: DateOnly, timeZone: z.string(), branch: z.string(),
  student: z.object({ id: z.uuid(), name: z.string() }), instructor: z.object({ id: z.uuid(), name: z.string() }),
  car: z.string(), pickup: z.string().nullable(), pickupId: z.uuid().nullable(), movedFromId: z.uuid().nullable(), purchaseId: z.uuid().nullable(),
  cancelledBy: z.string().nullable(), cancelReason: z.string().nullable(),
});
export type BookingView = z.infer<typeof BookingView>;
export const BookingList = z.object({ items: z.array(BookingView) });
/** `today` is on the branch's clock, so the app never uses the phone's. */
export const Calendar = BookingList.extend({ from: DateOnly, today: DateOnly });
