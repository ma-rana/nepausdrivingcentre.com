// The branch's own value first, then the school's, then the starting value from docs/BOOKING_RULES.md.
import { z } from "zod";
import type { Tx } from "../core/database";

const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const SETTINGS = {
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
};
const Shape = z.object(SETTINGS);
export type Settings = z.output<typeof Shape>;

export async function loadSettings(tx: Tx, schoolId: string, branchId: string): Promise<Settings> {
  const rows = await tx.setting.findMany({ where: { schoolId, name: { in: Object.keys(SETTINGS) }, scope: { in: [branchId, "SCHOOL"] } } });
  const found: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(SETTINGS)) {
    const row = rows.find((r) => r.name === name && r.scope === branchId) ?? rows.find((r) => r.name === name);
    // A broken value never stops the school: the starting value is used.
    if (row && schema.safeParse(row.value).success) found[name] = row.value;
  }
  return Shape.parse(found);
}

export const policyOf = ({ freeHours, freeLateChanges, lateChoice, lateFeeCents }: Settings) => ({ freeHours, freeLateChanges, lateChoice, lateFeeCents });
export const StoredPolicy = Shape.pick({ freeHours: true, freeLateChanges: true, lateChoice: true, lateFeeCents: true });
