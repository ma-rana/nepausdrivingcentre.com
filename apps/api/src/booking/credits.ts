// Credit is a list of minutes that only grows. Lock the student before calling anything that writes here.
import type { Tx } from "../core/database";
import { AppError, notFound } from "../core/errors";
import type { CreditReason } from "../generated/prisma/client";

/** A purchase whose card page was opened but never paid is not a purchase yet. */
export const PAID = { OR: [{ priceCents: 0 }, { payments: { some: { status: "SUCCEEDED" as const } } }] };

interface Who { schoolId: string; studentId: string; branchId: string }
export interface Pool { purchaseId: string | null; name: string; minutes: number; expiresAt: Date | null }

/** One at a time for each student, so two requests cannot spend the same credit. NO KEY: another
 *  student's booking may still add a returned session here without waiting (that would deadlock). */
export async function lockStudent(tx: Tx, schoolId: string, studentId: string): Promise<void> {
  const rows = await tx.$queryRaw<unknown[]>`SELECT 1 FROM students WHERE school_id = ${schoolId}::uuid AND id = ${studentId}::uuid FOR NO KEY UPDATE`;
  if (rows.length !== 1) throw notFound();
}

/** What is left in each package that still counts at `at`: ends soonest first, then oldest. */
export async function pools(tx: Tx, { schoolId, studentId, branchId }: Who, at: Date): Promise<Pool[]> {
  const sums = await tx.creditEntry.groupBy({ by: ["purchaseId"], where: { schoolId, studentId, branchId }, _sum: { minutes: true } });
  const ids = sums.flatMap((s) => s.purchaseId ?? []);
  const bought = new Map((await tx.purchase.findMany({ where: { schoolId, id: { in: ids } } })).map((p) => [p.id, p]));
  const time = (d?: Date | null) => d?.getTime() ?? Infinity;
  return sums
    .map((s) => ({ minutes: s._sum.minutes ?? 0, purchaseId: s.purchaseId, purchase: s.purchaseId ? bought.get(s.purchaseId) : undefined }))
    .filter((s) => s.minutes > 0 && time(s.purchase?.expiresAt) > at.getTime())
    .sort((a, b) => {
      const [x, y] = [time(a.purchase?.expiresAt), time(b.purchase?.expiresAt)];
      return x === y ? time(a.purchase?.createdAt) - time(b.purchase?.createdAt) || 0 : x < y ? -1 : 1;
    })
    .map((s) => ({ purchaseId: s.purchaseId, minutes: s.minutes, name: s.purchase?.name ?? "Other credit", expiresAt: s.purchase?.expiresAt ?? null }));
}
export const balance = (list: readonly Pool[]) => list.reduce((sum, p) => sum + p.minutes, 0);

export async function spend(
  tx: Tx, who: Who, minutes: number, at: Date,
  entry: { reason: CreditReason; onceKey: string; bookingId?: string; note?: string; createdById: string },
): Promise<void> {
  let left = minutes;
  const { onceKey, ...rest } = entry;
  const rows = [];
  for (const pool of await pools(tx, who, at)) {
    if (left === 0) break;
    const take = Math.min(left, pool.minutes);
    left -= take;
    rows.push({ ...who, ...rest, purchaseId: pool.purchaseId, minutes: -take, onceKey: `${onceKey}:${pool.purchaseId ?? "other"}` });
  }
  if (left > 0) throw new AppError(409, "NO_CREDIT", "There is not enough lesson time left. Buy a package first.");
  await tx.creditEntry.createMany({ data: rows });
}

/** Puts a lesson's minutes back where they came from. Calling it twice changes nothing. */
export async function giveBack(tx: Tx, booking: { schoolId: string; id: string; studentId: string }, createdById: string | null): Promise<boolean> {
  const { schoolId, id: bookingId, studentId } = booking;
  const lines = await tx.creditEntry.findMany({
    where: { schoolId, bookingId, reason: { in: ["BOOKING", "BOOKING_RETURN"] } }, include: { purchase: { select: { expiresAt: true } } },
  });
  if (lines.reduce((sum, l) => sum + l.minutes, 0) >= 0) return false;
  // The branch may have changed since. A package that ended meanwhile must not swallow the returned time.
  const { branchId } = await tx.student.findFirstOrThrow({ where: { schoolId, id: studentId } });
  const { count } = await tx.creditEntry.createMany({
    data: lines.filter((l) => l.reason === "BOOKING").map((l) => ({
      schoolId, studentId, branchId, bookingId, createdById, minutes: -l.minutes, reason: "BOOKING_RETURN" as const,
      purchaseId: l.purchase?.expiresAt && l.purchase.expiresAt <= new Date() ? null : l.purchaseId,
      onceKey: `return:${bookingId}:${l.purchaseId ?? "other"}`,
    })),
    skipDuplicates: true,
  });
  return count > 0;
}

/** Credit is used in the branch where it is. When the student moves, it moves too. */
export async function moveCredit(tx: Tx, { schoolId, studentId, branchId }: Who, toBranchId: string, createdById: string): Promise<void> {
  const move = `${toBranchId}:${Date.now()}`;
  const list = await pools(tx, { schoolId, studentId, branchId }, new Date());
  await tx.creditEntry.createMany({
    data: list.flatMap((p) => [
      { schoolId, studentId, branchId, purchaseId: p.purchaseId, minutes: -p.minutes, reason: "TRANSFER" as const, createdById, onceKey: `transfer-out:${studentId}:${move}:${p.purchaseId ?? "other"}` },
      { schoolId, studentId, branchId: toBranchId, purchaseId: p.purchaseId, minutes: p.minutes, reason: "TRANSFER" as const, createdById, onceKey: `transfer-in:${studentId}:${move}:${p.purchaseId ?? "other"}` },
    ]),
  });
}
