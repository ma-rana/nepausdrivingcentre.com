import type { Tx } from "../core/database";

/** The newest version of each policy for this student: the branch's own text, otherwise the school's. */
export async function currentPolicies(tx: Tx, schoolId: string, userId: string) {
  const { branchId } = await tx.student.findFirstOrThrow({ where: { schoolId, userId } });
  const rows = await tx.policyDocument.findMany({
    where: { schoolId, publishedAt: { not: null }, OR: [{ branchId }, { branchId: null }] }, orderBy: { version: "desc" },
    include: { policyAcceptances: { where: { userId }, select: { id: true } } },
  });
  return (["TERMS", "PRIVACY", "CANCELLATION", "SCHOOL_RULES"] as const).flatMap((type) => {
    const p = rows.find((r) => r.type === type && r.branchId === branchId) ?? rows.find((r) => r.type === type);
    return p ? [{ ...p, accepted: p.policyAcceptances.length > 0 }] : [];
  });
}
