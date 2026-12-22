// Phase 2 shapes: branches, students, instructors, cars.
import { z } from "zod";
import type { Transitions } from "./state";

const text = (max: number) => z.string().trim().min(1).max(max);
const maybe = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable().default(null);
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const phone = z.string().trim().regex(/^\+?[\d ()-]{6,25}$/, "Enter a phone number");
export const DateOnly = z.iso.date();
export const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time such as 09:00");
export const Transmission = z.enum(["AUTOMATIC", "MANUAL"]);

export const StudentStatus = z.enum(["PENDING", "ACTIVE", "ON_HOLD", "PASSED", "LEFT"]);
export type StudentStatus = z.infer<typeof StudentStatus>;
export const STUDENT_TRANSITIONS: Transitions<StudentStatus> = {
  PENDING: ["ACTIVE", "LEFT"],
  ACTIVE: ["ON_HOLD", "PASSED", "LEFT"],
  ON_HOLD: ["ACTIVE", "PASSED", "LEFT"],
  PASSED: ["ACTIVE", "LEFT"],
  LEFT: ["ACTIVE"],
};

// --- Branches ---
export const STATES = ["WA", "VIC"] as const;
export const STATE_TIME_ZONES = { WA: "Australia/Perth", VIC: "Australia/Melbourne" } as const satisfies Record<(typeof STATES)[number], string>;

export const BranchInput = z.strictObject({
  name: text(60), city: text(60), phone: phone.or(z.literal("")).transform((v) => v || null),
  email: email.or(z.literal("")).transform((v) => v || null), address: maybe(200),
});
/** The time zone follows the state. `copyFrom` copies settings and learner rules. */
export const BranchCreate = BranchInput.extend({ state: z.enum(STATES), copyFrom: z.uuid().nullable().default(null) });
export const Branch = z.object({
  id: z.uuid(), name: z.string(), city: z.string(), state: z.string(), timeZone: z.string(), status: z.enum(["ACTIVE", "CLOSED"]),
  phone: z.string().nullable(), email: z.string().nullable(), address: z.string().nullable(),
});
export const BranchList = z.object({ items: z.array(Branch) });

/** What a learner in this branch's state must do, from a date. The school enters it from the state's own website. */
export const LearnerRuleInput = z.strictObject({
  effectiveFrom: DateOnly, requiredHours: z.number().int().min(0).max(500), nightHours: z.number().int().min(0).max(500),
  underAge: z.number().int().min(0).max(120), logBookWording: text(500),
}).refine((r) => r.nightHours <= r.requiredHours, { path: ["nightHours"], message: "Night hours are part of the total hours" });
export const LearnerRuleList = z.object({ items: z.array(z.object({ ...LearnerRuleInput.shape, id: z.uuid() })) });

// --- Students ---
export const AddressInput = z.strictObject({
  label: text(40), street: text(120), suburb: text(80), postcode: z.string().regex(/^\d{4}$/, "Use a 4-digit postcode"),
});
const studentFields = {
  name: text(100), phone, transmission: Transmission,
  emergencyName: maybe(100), emergencyPhone: phone.or(z.literal("")).nullable().default(null).transform((v) => v || null),
  under18: z.boolean(), // not stored: it only makes the guardian's details required
  guardianName: maybe(100), guardianPhone: phone.or(z.literal("")).nullable().default(null).transform((v) => v || null),
  officeNotes: maybe(2000),
};
const guardianKnown = (s: { under18: boolean; guardianName: string | null; guardianPhone: string | null }) =>
  !s.under18 || !!(s.guardianName && s.guardianPhone);
const guardianMissing = { path: ["guardianName"], message: "A student under 18 needs a parent or guardian's name and phone" };
export const StudentCreate = z.strictObject({ ...studentFields, email, branchId: z.uuid() }).refine(guardianKnown, guardianMissing);
export const StudentUpdate = z.strictObject(studentFields).refine(guardianKnown, guardianMissing);
/** Strict on purpose: a licence number or photo is refused, never stored. */
export const LicenceCheck = z.strictObject({ expiresOn: DateOnly });
export const StudentStatusChange = z.strictObject({ status: StudentStatus });
export const StudentPlacement = z.strictObject({ branchId: z.uuid(), instructorId: z.uuid().nullable() });

export const StudentDetail = z.object({
  id: z.uuid(), name: z.string(), email: z.string(), phone: z.string().nullable(), status: StudentStatus,
  branch: z.object({ id: z.uuid(), name: z.string() }),
  instructor: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  transmission: Transmission, licenceCheckedAt: z.iso.datetime().nullable(), licenceExpiresOn: DateOnly.nullable(),
  emergencyName: z.string().nullable(), emergencyPhone: z.string().nullable(),
  guardianName: z.string().nullable(), guardianPhone: z.string().nullable(),
  addresses: z.array(z.object({ ...AddressInput.shape, id: z.uuid() })),
  officeNotes: z.string().nullable().optional(), // sent to the owner only
});
export type StudentDetail = z.infer<typeof StudentDetail>;

// --- Instructors ---
export const InstructorFields = z.strictObject({
  name: text(100), phone, licenceNumber: text(40), licenceExpiresOn: DateOnly,
  languages: z.array(text(40)).max(20).default([]), bio: maybe(1000),
  maxActiveStudents: z.number().int().min(0).max(500).nullable().default(null),
});
export const InstructorCreate = InstructorFields.extend({ email, branchId: z.uuid() });

const range = z.strictObject({ startTime: ClockTime, endTime: ClockTime })
  .refine((r) => r.startTime < r.endTime, { message: "The end must be after the start" });
const apart = (list: { startTime: string; endTime: string }[]) =>
  [...list].sort((a, b) => a.startTime.localeCompare(b.startTime)).every((r, i, all) => i === 0 || all[i - 1]!.endTime <= r.startTime);
const overlap = { message: "These times overlap" };

export const WeeklyHours = z.strictObject({
  days: z.array(z.strictObject({ weekday: z.number().int().min(1).max(7), ranges: z.array(range).max(6).refine(apart, overlap) }))
    .max(7).refine((d) => new Set(d.map((x) => x.weekday)).size === d.length, "Each weekday once"),
});
/** Replaces the weekly hours for one date. No ranges = a day off. null = back to the weekly hours. */
export const DayHours = z.strictObject({ ranges: z.array(range).max(6).refine(apart, overlap).nullable() });
/** Dates and times on the branch's clock. */
export const TimeOffInput = z.strictObject({
  fromDate: DateOnly, fromTime: ClockTime, toDate: DateOnly, toTime: ClockTime, reason: maybe(200),
}).refine((t) => `${t.fromDate}T${t.fromTime}` < `${t.toDate}T${t.toTime}`, { path: ["toDate"], message: "The end must be after the start" });
export const ServiceAreas = z.strictObject({
  areas: z.array(z.strictObject({ suburb: text(80), postcode: z.string().regex(/^\d{4}$/, "Use a 4-digit postcode") })).max(200),
});
export const MoveStudents = z.strictObject({ toInstructorId: z.uuid() });
export const ActiveChange = z.strictObject({ active: z.boolean() });

// --- Cars ---
export const VehicleInput = z.strictObject({
  name: text(60), registration: text(12).transform((v) => v.toUpperCase()), transmission: Transmission,
  registrationExpiresOn: DateOnly.nullable().default(null), insuranceExpiresOn: DateOnly.nullable().default(null),
  active: z.boolean().default(true),
});
export const VehicleCreate = VehicleInput.extend({ instructorId: z.uuid() });

const TimeOff = z.object({ id: z.uuid(), startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), reason: z.string().nullable() });
export const Vehicle = z.object({ ...VehicleInput.shape, id: z.uuid(), instructorId: z.uuid(), timeOff: z.array(TimeOff) });
export const InstructorSummary = z.object({
  id: z.uuid(), name: z.string(), branchId: z.uuid(), branch: z.string(), active: z.boolean(),
  licenceExpiresOn: DateOnly, students: z.number().int(), maxStudents: z.number().int(), cars: z.array(z.string()),
});
export const InstructorList = z.object({ items: z.array(InstructorSummary) });
export const InstructorDetail = InstructorSummary.omit({ cars: true }).extend({
  email: z.string(), phone: z.string().nullable(), licenceNumber: z.string(), languages: z.array(z.string()), bio: z.string().nullable(),
  maxActiveStudents: z.number().int().nullable(), timeZone: z.string(),
  hours: z.array(z.object({ weekday: z.number(), startTime: z.string(), endTime: z.string() })),
  days: z.array(z.object({ date: DateOnly, ranges: z.array(z.object({ startTime: z.string(), endTime: z.string() })) })),
  timeOff: z.array(TimeOff), areas: z.array(z.object({ suburb: z.string(), postcode: z.string() })), vehicles: z.array(Vehicle),
});
export type InstructorDetail = z.infer<typeof InstructorDetail>;

export const Created = z.object({ id: z.uuid() });

// --- Overview ---
export const LimitName = z.enum(["INSTRUCTORS", "ACTIVE_STUDENTS", "BRANCHES"]);
export type LimitName = z.infer<typeof LimitName>;
export const Overview = z.object({
  usage: z.array(z.object({ name: LimitName, used: z.number(), max: z.number() })),
  waitingForApproval: z.number(),
  lessonsWaiting: z.array(z.object({ id: z.uuid(), startsAt: z.string(), timeZone: z.string(), student: z.string() })),
  expiring: z.array(z.object({
    kind: z.enum(["INSTRUCTOR_LICENCE", "CAR_REGISTRATION", "CAR_INSURANCE"]),
    label: z.string(), expiresOn: DateOnly, days: z.number(), instructorId: z.uuid(),
  })),
});
