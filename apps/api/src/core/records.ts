// The two records that only grow. IDs only: never a name, email, phone number or address.
import type { Prisma } from "../generated/prisma/client";
import type { Tx } from "./database";

export interface AuditEntry {
  schoolId: string;
  actor: { type: "USER" | "PLATFORM_ADMIN"; id: string } | { type: "SYSTEM" };
  action: string; // "student.approved"
  recordType: string;
  recordId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  reason?: string;
}

/** Call inside the same transaction as the change. */
export async function writeAudit(tx: Tx, { actor, ...entry }: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: { ...entry, actorType: actor.type, actorId: actor.type === "SYSTEM" ? null : actor.id },
  });
}

export type SecurityEventType =
  | "LOGIN" | "LOGIN_FAILED" | "TOO_MANY_ATTEMPTS" | "TWO_STEP_FAILED" | "TWO_STEP_SET_UP"
  | "BACKUP_CODE_USED" | "PASSWORD_RESET" | "REFRESH_TOKEN_REUSED" | "LOGOUT_ALL" | "ACCOUNT_DELETED"
  | "DEVICE_TRUSTED" | "DEVICES_FORGOTTEN" | "BACKUP_CODES_RENEWED" | "TWO_STEP_MOVED" | "EXPORT";

export async function writeSecurityEvent(
  tx: Tx,
  event: { schoolId: string; type: SecurityEventType; success: boolean; accountId?: string; ip?: string; device?: string; detail?: Prisma.InputJsonObject },
): Promise<void> {
  await tx.securityEvent.create({ data: event });
}
