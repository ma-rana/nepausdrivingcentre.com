// The branch's own value first, then the school's, then the starting value from docs/BOOKING_RULES.md.
import { Settings, SETTINGS } from "@lms/shared";
import type { Tx } from "../core/database";
import { featuresOff } from "./features";

export type { Settings } from "@lms/shared";

/** `scope`: a branch id, or "SCHOOL" for the school's own values. */
export async function savedSettings(tx: Tx, schoolId: string, scope: string): Promise<Settings> {
  const rows = await tx.setting.findMany({ where: { schoolId, name: { in: Object.keys(SETTINGS) }, scope: { in: [scope, "SCHOOL"] } } });
  const found: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(SETTINGS)) {
    const row = rows.find((r) => r.name === name && r.scope === scope) ?? rows.find((r) => r.name === name);
    // A broken value never stops the school: the starting value is used.
    if (row && schema.safeParse(row.value).success) found[name] = row.value;
  }
  return Settings.parse(found);
}
/** What counts now. Something Topsolves switched off is not used, and the school's own choice stays saved. */
export async function loadSettings(tx: Tx, schoolId: string, scope: string): Promise<Settings> {
  const s = await savedSettings(tx, schoolId, scope);
  if (s.lateChoice !== "CHARGE_FEE" && !s.approveBookings) return s;
  const off = await featuresOff(tx, schoolId);
  if (off.has("LATE_FEE") && s.lateChoice === "CHARGE_FEE") s.lateChoice = SETTINGS.lateChoice.parse(undefined);
  if (off.has("BOOKING_APPROVAL")) s.approveBookings = false;
  return s;
}

export const policyOf = ({ freeHours, freeLateChanges, lateChoice, lateFeeCents }: Settings) => ({ freeHours, freeLateChanges, lateChoice, lateFeeCents });
export const StoredPolicy = Settings.pick({ freeHours: true, freeLateChanges: true, lateChoice: true, lateFeeCents: true });
