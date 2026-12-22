// The branch's own value first, then the school's, then the starting value from docs/BOOKING_RULES.md.
import { Settings, SETTINGS } from "@lms/shared";
import type { Tx } from "../core/database";

export type { Settings } from "@lms/shared";

/** `scope`: a branch id, or "SCHOOL" for the school's own values. */
export async function loadSettings(tx: Tx, schoolId: string, scope: string): Promise<Settings> {
  const rows = await tx.setting.findMany({ where: { schoolId, name: { in: Object.keys(SETTINGS) }, scope: { in: [scope, "SCHOOL"] } } });
  const found: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(SETTINGS)) {
    const row = rows.find((r) => r.name === name && r.scope === scope) ?? rows.find((r) => r.name === name);
    // A broken value never stops the school: the starting value is used.
    if (row && schema.safeParse(row.value).success) found[name] = row.value;
  }
  return Settings.parse(found);
}

export const policyOf = ({ freeHours, freeLateChanges, lateChoice, lateFeeCents }: Settings) => ({ freeHours, freeLateChanges, lateChoice, lateFeeCents });
export const StoredPolicy = Settings.pick({ freeHours: true, freeLateChanges: true, lateChoice: true, lateFeeCents: true });
