// Import `env` instead of reading process.env. The API refuses to start when a value is missing.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const secret = z.string().min(32).refine((v) => !v.includes("CHANGE_ME"), "still the example value");
const optional = z.string().optional().transform((v) => v || undefined);

const Env = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]),
    DATABASE_URL: z.url(),
    PLATFORM_DATABASE_URL: z.url(),
    API_PORT: z.coerce.number().int().default(4300),
    PLATFORM_DOMAIN: z.string().min(3),
    ACCESS_TOKEN_SECRET: secret,
    ACCESS_TOKEN_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
    REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    TOTP_ENCRYPTION_KEY: secret,
    WEB_TO_API_SECRET: secret,
    WEB_PORT: z.coerce.number().int().default(3400),
    EMAIL_TRANSPORT: z.enum(["console", "provider"]),
    RESEND_API_KEY: optional,
    SMTP2GO_API_KEY: optional, // the backup; without it a failed email is only tried again later
    EMAIL_FROM: z.string().min(3),
    PUSH_TRANSPORT: z.enum(["console", "expo"]).default("console"),
    EXPO_ACCESS_TOKEN: optional,
    /** Private photos. A folder that is backed up and that no web server shows. */
    FILES_DIR: z.string().min(1).default(fileURLToPath(new URL("../../../.local/files", import.meta.url))),
    SITES_DIR: optional, // where finished public websites are written; empty = none are built
    STRIPE_SECRET_KEY: optional,
    STRIPE_WEBHOOK_SECRET: optional,
  })
  .refine((e) => e.NODE_ENV !== "production" || e.EMAIL_TRANSPORT === "provider", {
    path: ["EMAIL_TRANSPORT"], message: "production must send real email",
  })
  .refine((e) => e.EMAIL_TRANSPORT !== "provider" || !!e.RESEND_API_KEY, {
    path: ["RESEND_API_KEY"], message: "needed to send real email",
  })
  .refine((e) => !e.STRIPE_SECRET_KEY === !e.STRIPE_WEBHOOK_SECRET, {
    path: ["STRIPE_WEBHOOK_SECRET"], message: "set both Stripe values or neither",
  });

export type Env = z.infer<typeof Env>;

export function readEnv(source: Record<string, string | undefined>): Env {
  const result = Env.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  throw new Error(`Invalid environment:\n${problems.join("\n")}`);
}

/** Reads .env from the repository root when it exists. Values already set (services, CI) are kept. */
export function loadEnv(): Env {
  const file = new URL("../../../.env", import.meta.url);
  if (existsSync(file)) process.loadEnvFile(file);
  return readEnv(process.env);
}
