// The school's own rules. A branch may have its own value; otherwise the school's counts, then the starting value.
import { z } from "zod";

const whole = (min: number, max: number) => z.number().int().min(min).max(max);
export const SETTINGS = {
  lessonMinutes: whole(15, 480).default(60),
  travelGapMinutes: whole(0, 240).default(15),
  slotStepMinutes: whole(5, 120).default(15),
  minNoticeHours: whole(0, 336).default(12),
  maxAheadDays: whole(1, 365).default(56),
  lessonsPerDay: whole(1, 24).default(7),
  upcomingPerStudent: whole(1, 100).default(4),
  studentsPerInstructor: whole(0, 500).default(15),
  freeHours: whole(0, 336).default(24),
  freeLateChanges: whole(0, 100).default(1),
  lateChoice: z.enum(["USE_SESSION", "CHARGE_FEE", "NOTHING"]).default("USE_SESSION"),
  lateFeeCents: whole(0, 100_000).nullable().default(null),
  firstReminderHours: whole(0, 168).default(24), // 0 turns it off
  lastReminderHours: whole(0, 168).default(2),
  noShowMinutes: whole(0, 120).default(15),
  approveBookings: z.boolean().default(false), // a student's booking waits for the school
  approvalHours: whole(1, 168).default(48), // then the time is free again
};
export const Settings = z.object(SETTINGS);
export type Settings = z.output<typeof Settings>;
export type SettingName = keyof typeof SETTINGS;

export const SettingsQuery = z.strictObject({ branchId: z.uuid().optional() });
/** `own`: the names that were set exactly here, not inherited. */
export const SettingsView = z.object({ values: Settings, own: z.array(z.string()) });
/** null takes the value away, so the school's or the starting value counts again. */
export const SettingsInput = z.strictObject({
  branchId: z.uuid().nullable(),
  values: z.partialRecord(z.enum(Object.keys(SETTINGS) as [SettingName, ...SettingName[]]), z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

export const PolicyType = z.enum(["TERMS", "PRIVACY", "CANCELLATION", "SCHOOL_RULES"]);
export const POLICY_NAME: Record<z.infer<typeof PolicyType>, string> = {
  TERMS: "Terms", PRIVACY: "Privacy", CANCELLATION: "Changes and cancellations", SCHOOL_RULES: "School rules",
};
export const PolicyInput = z.strictObject({ type: PolicyType, branchId: z.uuid().nullable(), body: z.string().trim().min(20).max(50_000) });
const policy = { id: z.string(), type: PolicyType, version: z.number(), body: z.string(), publishedAt: z.string() };
export const PolicyList = z.object({ items: z.array(z.object({ ...policy, branchId: z.string().nullable(), current: z.boolean(), accepted: z.number() })) });
export const MyPolicies = z.object({ items: z.array(z.object({ ...policy, accepted: z.boolean() })) });
export const PolicyAccept = z.strictObject({ ids: z.array(z.uuid()).min(1).max(10) });
