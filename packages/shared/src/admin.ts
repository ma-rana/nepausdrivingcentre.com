// The security portal. It shows ids, never a name, phone number or email, unless the owner allows it for a limited time.
import { z } from "zod";

export const AdminLoginRequest = z.strictObject({ host: z.string().max(255), email: z.email().max(200).transform((e) => e.toLowerCase()), password: z.string().min(1).max(200) });
export const AdminLoginResponse = z.object({ next: z.enum(["TWO_STEP", "SET_UP_TWO_STEP"]), challenge: z.string() });
export const AdminToken = z.object({ accessToken: z.string(), accessExpiresAt: z.string() });
export const AdminMe = z.object({ email: z.string(), school: z.string(), schoolStatus: z.string() });

export const SecurityOverview = z.object({
  day: z.object({ logins: z.number(), failedLogins: z.number(), tooMany: z.number(), exports: z.number() }), locked: z.number(),
  health: z.object({ worker: z.boolean(), failedJobs: z.number(), paymentProblems: z.number() }),
});
export const SecurityQuery = z.strictObject({ type: z.string().max(40).optional(), accountId: z.uuid().optional(), cursor: z.uuid().optional() });
export const SecurityList = z.object({
  items: z.array(z.object({ id: z.uuid(), at: z.string(), type: z.string(), success: z.boolean(), accountId: z.string().nullable(), device: z.string().nullable(), ip: z.string().nullable(), detail: z.record(z.string(), z.unknown()) })),
  nextCursor: z.uuid().nullable(),
});
export const AdminAuditQuery = z.strictObject({ cursor: z.uuid().optional() });
export const AdminAuditList = z.object({
  items: z.array(z.object({ id: z.uuid(), at: z.string(), actorType: z.string(), actorId: z.string().nullable(), action: z.string(), recordType: z.string(), recordId: z.string().nullable(), before: z.unknown(), after: z.unknown(), hasReason: z.boolean() })),
  nextCursor: z.uuid().nullable(),
});
export const AccountQuery = z.strictObject({ id: z.uuid() });
export const AccountView = z.object({
  id: z.uuid(), role: z.string(), status: z.string(), openLogins: z.number(),
  /** Only while the owner allows it. */
  person: z.object({ name: z.string(), email: z.string(), phone: z.string().nullable() }).nullable(),
});
export const AccountAction = z.strictObject({ id: z.uuid(), action: z.enum(["LOCK", "UNLOCK", "END_LOGINS", "FORCE_RESET"]), reason: z.string().trim().min(3).max(300) });

// The owner's side.
export const SupportAccessInput = z.strictObject({ adminId: z.uuid(), hours: z.number().int().min(1).max(72), reason: z.string().trim().min(3).max(300) });
export const SupportAccessEnd = z.strictObject({ id: z.uuid() });
export const SupportView = z.object({
  admins: z.array(z.object({ id: z.uuid(), email: z.string() })), access: z.array(z.object({ id: z.uuid(), adminId: z.uuid(), endsAt: z.string(), reason: z.string() })),
});
