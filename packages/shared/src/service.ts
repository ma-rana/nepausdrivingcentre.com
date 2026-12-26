// The service between Topsolves and a school: what is switched on, the plan, invoices and requests.
import { z } from "zod";
import { CHECKLIST_STATUSES } from "./checklist";
import type { Transitions } from "./state";
import { DateOnly } from "./people";

/** Topsolves decides which of these a school gets. Off hides the feature and keeps its data. */
export const FEATURES = {
  CARD_PAYMENTS: { title: "Card payments", about: "Students pay in the app. The money goes straight to the school." },
  LESSON_CARDS: { title: "Lesson cards", about: "Students read a short card before each lesson." },
  SESSION_QUIZ: { title: "Quiz after a lesson", about: "Three quick questions about what was practised." },
  MULTI_BRANCH: { title: "Several branches", about: "More than one branch, each with its own prices and time zone." },
  SERVICES: { title: "Services and add-ons", about: "Sell driving tests and other single items." },
  LATE_FEE: { title: "Late fees", about: "Charge a fee for a late change, not a session." },
  BOOKING_APPROVAL: { title: "Booking approval", about: "The school confirms each lesson a student books." },
  SKETCH_PHOTOS: { title: "Sketch photos", about: "Instructors save a photo of their drawing to the lesson." },
  ANNOUNCEMENTS: { title: "Announcements", about: "One message to all students or one branch." },
  DATA_EXPORT: { title: "Data export", about: "Download students, lessons and payments as a file." },
} as const;
export type FeatureName = keyof typeof FEATURES;
export const FEATURE_NAMES = Object.keys(FEATURES) as [FeatureName, ...FeatureName[]];
const Feature = z.enum(FEATURE_NAMES);

/** Closing a school is not here: it needs a final notice and is done by hand. */
export const SCHOOL_STATUSES = ["ACTIVE", "PAYMENT_DUE", "LIMITED", "PAUSED"] as const;
export type SchoolStatus = (typeof SCHOOL_STATUSES)[number] | "CLOSED";
export const SCHOOL_TRANSITIONS: Transitions<SchoolStatus> = {
  ACTIVE: ["PAYMENT_DUE", "LIMITED", "PAUSED"],
  PAYMENT_DUE: ["ACTIVE", "LIMITED", "PAUSED"],
  LIMITED: ["ACTIVE", "PAYMENT_DUE", "PAUSED"],
  PAUSED: ["ACTIVE", "PAYMENT_DUE", "LIMITED"],
  CLOSED: [],
};

const LimitName = z.enum(["INSTRUCTORS", "ACTIVE_STUDENTS", "BRANCHES"]);
const InvoiceView = z.object({
  id: z.uuid(), number: z.string(), month: z.string(), amountCents: z.number(), lines: z.array(z.object({ name: z.string(), cents: z.number() })),
  sentAt: z.string().nullable(), paidAt: z.string().nullable(),
});
export type ServiceInvoice = z.output<typeof InvoiceView>;
export const REQUEST_ANSWERS = ["DONE", "PLANNED", "DECLINED"] as const;
const RequestView = z.object({ id: z.uuid(), feature: Feature.nullable(), message: z.string(), at: z.string(), state: z.enum(["OPEN", ...REQUEST_ANSWERS]), answer: z.string().nullable(), answeredAt: z.string().nullable() });
export type ServiceRequest = z.output<typeof RequestView>;

// --- Emergency help: one hour, only to get people back into their account ---
export const HELP_ACTIONS = ["UNLOCK", "END_LOGINS", "RESET_PASSWORD", "RESET_TWO_STEP"] as const;
export type HelpAction = (typeof HELP_ACTIONS)[number];
const HelpState = z.object({ by: z.enum(["OWNER", "TOPSOLVES"]), until: z.string(), reason: z.string() }).nullable();
export type HelpState = z.output<typeof HelpState>;
export const HelpStart = z.strictObject({ reason: z.string().trim().min(10, "Write a full sentence").max(300) });
export const HelpFind = z.strictObject({ email: z.string().trim().toLowerCase().max(254).pipe(z.email()) });
export const HelpPerson = z.object({ person: z.object({ id: z.uuid(), name: z.string(), role: z.string(), status: z.string(), twoStep: z.boolean(), openLogins: z.number() }).nullable() });
export const HelpAct = z.strictObject({ id: z.uuid(), action: z.enum(HELP_ACTIONS), reason: z.string().trim().min(3).max(300) });

const service = {
  school: z.object({ name: z.string(), status: z.enum([...SCHOOL_STATUSES, "CLOSED"]), portalUrl: z.string() }),
  plan: z.object({ code: z.string(), name: z.string(), monthlyCents: z.number(), endsOn: z.string().nullable() }),
  features: z.array(z.object({ name: Feature, on: z.boolean(), endsOn: z.string().nullable() })),
  usage: z.array(z.object({ name: LimitName, used: z.number(), max: z.number(), standard: z.number(), endsOn: z.string().nullable() })),
  lessons30: z.number(), invoices: z.array(InvoiceView), requests: z.array(RequestView),
  health: z.object({ worker: z.boolean(), lastBackupAt: z.string().nullable() }), help: HelpState,
};
export const ServiceView = z.object(service);
export type ServiceView = z.output<typeof ServiceView>;
export const ServiceRequestInput = z.strictObject({ feature: Feature.nullable(), message: z.string().trim().min(3).max(1000) });

// --- Topsolves' side ---
export const TeamView = z.object({
  ...service, email: z.string(),
  plans: z.array(z.object({ code: z.string(), name: z.string(), monthlyCents: z.number() })),
  failedJobs: z.array(z.object({ name: z.string(), count: z.number() })),
  server: z.object({ diskFreePercent: z.number(), memoryFreePercent: z.number(), upHours: z.number() }),
});
export type TeamView = z.output<typeof TeamView>;
const reason = z.string().trim().min(3).max(300);
export const FeatureSwitch = z.strictObject({ name: Feature, on: z.boolean(), endsOn: DateOnly.nullable().default(null) })
  .refine((f) => f.on || !f.endsOn, { message: "Only a feature that is on can have an end date", path: ["endsOn"] });
export const PlanChange = z.strictObject({ code: z.string().max(40), endsOn: DateOnly.nullable().default(null) });
/** null = the plan's own number again. */
export const LimitChange = z.strictObject({ name: LimitName, value: z.number().int().min(0).max(100_000).nullable(), endsOn: DateOnly.nullable().default(null) });
export const StatusChange = z.strictObject({ status: z.enum(SCHOOL_STATUSES), reason });
export const RequestAnswer = z.strictObject({ id: z.uuid(), state: z.enum(REQUEST_ANSWERS), answer: reason });
export const InvoiceDraft = z.strictObject({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, "Choose a month"), discountCents: z.number().int().min(0), discountReason: z.string().trim().max(100).default("") })
  .refine((i) => !i.discountCents || i.discountReason.length > 2, { message: "Write why there is a discount", path: ["discountReason"] });
export const InvoiceStep = z.strictObject({ id: z.uuid(), step: z.enum(["SEND", "PAID"]) });
export const TeamChecklistChange = z.strictObject({ id: z.uuid(), status: z.enum(CHECKLIST_STATUSES).nullable(), plannedFor: DateOnly.nullable() });
export const TeamChecklistAdd = z.strictObject({ side: z.enum(["TOP_SOLVES", "SCHOOL"]), title: z.string().trim().min(3).max(150) });
