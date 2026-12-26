import type { Tx } from "../core/database";
import type { Jobs } from "../jobs/jobs";

/** A message to one person, once for each `onceKey`. No names or addresses: phones show it on a locked screen. */
export async function tell(tx: Tx, jobs: Jobs, schoolId: string, userIds: string[], n: { type: string; onceKey: string; title: string; body: string }): Promise<void> {
  const added = await tx.notification.createManyAndReturn({ data: userIds.map((userId) => ({ schoolId, userId, ...n })), skipDuplicates: true });
  for (const { id } of added) await jobs.sendNotification(tx, { schoolId, notificationId: id });
}
/** Also to a locked owner: locking somebody must never be a way to keep them from hearing about it. */
export async function tellOwners(tx: Tx, jobs: Jobs, schoolId: string, n: Parameters<typeof tell>[4]): Promise<void> {
  const owners = await tx.user.findMany({ where: { schoolId, role: "OWNER", status: { in: ["ACTIVE", "LOCKED"] } }, select: { id: true } });
  await tell(tx, jobs, schoolId, owners.map((o) => o.id), n);
}
