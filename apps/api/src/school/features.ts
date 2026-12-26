// The switches that only Topsolves changes. Without a row a feature is on. Off hides it and keeps its data.
import { FEATURE_NAMES, type FeatureName } from "@lms/shared";
import type { Tx } from "../core/database";
import { AppError } from "../core/errors";

export const isOff = (row: { enabled: boolean; endsAt: Date | null } | undefined, now = new Date()): boolean => !!row && (!row.enabled || (row.endsAt !== null && row.endsAt <= now));

export async function featuresOff(tx: Tx, schoolId: string): Promise<ReadonlySet<FeatureName>> {
  const rows = await tx.schoolFeature.findMany({ where: { schoolId } });
  return new Set(FEATURE_NAMES.filter((name) => isOff(rows.find((r) => r.name === name))));
}
export async function requireFeature(tx: Tx, schoolId: string, name: FeatureName): Promise<void> {
  if ((await featuresOff(tx, schoolId)).has(name)) throw new AppError(403, "FEATURE_OFF", "This is not part of the school's plan");
}
