// Request and response shapes. The API checks both directions; the portals and the app use the types.
import { z } from "zod";

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const password = z.string().min(10, "Use at least 10 characters").max(200);
const code = z.string().trim().regex(/^(\d{6}|[a-z0-9]{5}-[a-z0-9]{5})$/i, "Enter the 6-digit code");
const secretToken = z.string().min(20).max(4000);

/** Says only WHERE TO LOOK for the email. The password proves the rest. */
export const SchoolLocator = z.union([
  z.strictObject({ id: z.uuid() }), // the app knows its school
  z.strictObject({ host: z.string().min(3).max(253) }), // a portal knows its address
]);
export type SchoolLocator = z.infer<typeof SchoolLocator>;

export const RegisterRequest = z.strictObject({
  school: SchoolLocator,
  name: z.string().trim().min(1).max(100),
  email,
  password,
  phone: z.string().trim().min(6).max(30),
  branchId: z.uuid(),
  transmission: z.enum(["AUTOMATIC", "MANUAL"]),
});

export const LoginRequest = z.strictObject({
  school: SchoolLocator,
  audience: z.enum(["SCHOOL_APP", "OWNER_PORTAL"]),
  email,
  password: z.string().min(1).max(200),
  device: z.string().max(100).optional(),
  /** From an earlier login on this computer. It replaces the code, never the password. */
  trustedDevice: secretToken.optional(),
});

export const Tokens = z.object({
  accessToken: z.string(),
  accessExpiresAt: z.iso.datetime(),
  refreshToken: z.string(),
  refreshExpiresAt: z.iso.datetime(),
});
export type Tokens = z.infer<typeof Tokens>;

export const LoginResponse = z.discriminatedUnion("next", [
  z.object({ next: z.literal("DONE"), tokens: Tokens }),
  z.object({ next: z.literal("TWO_STEP"), challenge: z.string() }),
  z.object({ next: z.literal("SET_UP_TWO_STEP"), challenge: z.string() }),
]);
export type LoginResponse = z.infer<typeof LoginResponse>;

export const ChallengeRequest = z.strictObject({ challenge: secretToken });
export const TwoStepRequest = z.strictObject({ challenge: secretToken, code });
export const TwoStepLoginRequest = z.strictObject({ challenge: secretToken, code, trust: z.boolean().default(false), device: z.string().max(100).optional() });
export const TwoStepLoginResponse = Tokens.extend({ trustedDevice: z.object({ token: z.string(), expiresAt: z.iso.datetime() }).nullable() });
export const TwoStepSetupResponse = z.object({ secret: z.string(), uri: z.string(), account: z.string() });
/** Managing it later always asks for the password and a code again. */
export const ProveItsYou = z.strictObject({ password: z.string().min(1).max(200), code });
export const TwoStepStatus = z.object({ onSince: z.iso.datetime(), backupCodesLeft: z.int(), devices: z.array(z.object({ device: z.string().nullable(), since: z.iso.datetime(), until: z.iso.datetime() })) });
export const BackupCodesResponse = z.object({ backupCodes: z.array(z.string()) });
export const NewPhoneResponse = TwoStepSetupResponse.extend({ change: z.string() });
export const NewPhoneConfirm = z.strictObject({ change: secretToken, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });
export const TwoStepConfirmResponse = z.object({ tokens: Tokens, backupCodes: z.array(z.string()) });

export const RefreshRequest = z.strictObject({ refreshToken: secretToken });
export const EmailRequest = z.strictObject({ school: SchoolLocator, email });
export const VerifyEmailRequest = z.strictObject({ token: secretToken });
export const ResetPasswordRequest = z.strictObject({ token: secretToken, password });
export const Ok = z.object({ ok: z.literal(true) });

export const Me = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: z.enum(["STUDENT", "INSTRUCTOR", "OWNER"]),
  school: z.object({ id: z.uuid(), name: z.string(), status: z.string() }),
  /** Features that Topsolves switched off, so that a screen can hide them. The API refuses them anyway. */
  off: z.array(z.string()).default([]),
});
export type Me = z.infer<typeof Me>;

export const PublicSchool = z.object({
  id: z.uuid(),
  name: z.string(),
  branches: z.array(z.object({ id: z.uuid(), name: z.string(), city: z.string() })),
  /** The school works on its own domain, so its Topsolves address opens the service portal. */
  ownDomain: z.boolean().default(false),
});

export const PageQuery = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Office notes are left out on purpose: they must never reach a student. */
export const StudentSummary = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  branch: z.string(),
  status: z.string(),
});
export const StudentList = z.object({ items: z.array(StudentSummary), nextCursor: z.uuid().nullable() });
export type StudentList = z.infer<typeof StudentList>;

export const AuditList = z.object({
  items: z.array(z.object({
    id: z.uuid(), at: z.iso.datetime(), actorType: z.string(), actorId: z.uuid().nullable(),
    action: z.string(), recordType: z.string(), recordId: z.string().nullable(), reason: z.string().nullable(),
    actor: z.string(), before: z.unknown(), after: z.unknown(),
  })),
  nextCursor: z.uuid().nullable(),
});

export const ApiError = z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() });
