// Starts the real API against the lms_test database, connected as lms_app like the live system.
import "reflect-metadata";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Secret, TOTP } from "otpauth";
import { hashPassword } from "../src/auth/secrets";
import { Database } from "../src/core/database";
import { createApp } from "../src/create-app";
import { readEnv } from "../src/env";
import { Jobs, type EmailJob } from "../src/jobs/jobs";
import { Mailer } from "../src/jobs/mailer";
import { seedSchool } from "./seed";

const file = new URL("../../../.env", import.meta.url);
if (existsSync(file)) process.loadEnvFile(file);
const testDb = (url: string | undefined) => {
  if (!url) throw new Error("Run `npm run setup` first");
  const u = new URL(url);
  u.pathname = "/lms_test"; // never the development or live database
  return u.href;
};

export const env = readEnv({
  ...process.env, NODE_ENV: "test", EMAIL_TRANSPORT: "console", STRIPE_SECRET_KEY: "sk_test_never_used", STRIPE_WEBHOOK_SECRET: "whsec_only_for_tests", FILES_DIR: fileURLToPath(new URL("../../../.local/test-files", import.meta.url)),
  DATABASE_URL: testDb(process.env.DATABASE_URL), PLATFORM_DATABASE_URL: testDb(process.env.PLATFORM_DATABASE_URL),
});
export const PASSWORD = "correct-horse-battery";

export interface Reply { status: number; body: any }

export async function startApi() {
  const app: NestExpressApplication = await createApp(env, { quiet: true });
  await app.listen(0, "127.0.0.1");
  const url = await app.getUrl();
  const db = app.get(Database);
  const mailer = app.get(Mailer);
  const { boss } = app.get(Jobs);
  const passwordHash = await hashPassword(PASSWORD);

  const file = Number(process.env.VITEST_WORKER_ID ?? 1); // different for every test file, so files never share a school
  let run = 0;
  let schoolIds: string[] = [];
  const domain = (key: string) => `${key}${file}-${run}.localhost`;

  async function call(method: string, path: string, o: { token?: string; body?: unknown; ip?: string } = {}): Promise<Reply> {
    const res = await fetch(url + path, {
      method,
      headers: {
        "content-type": "application/json",
        ...(o.token ? { authorization: `Bearer ${o.token}` } : {}),
        // Each test has its own address, so tests do not use up each other's limits.
        "x-visitor-ip": o.ip ?? `198.18.${file}.${run}`, "x-web-secret": env.WEB_TO_API_SECRET,
      },
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
    });
    return { status: res.status, body: await res.json() };
  }

  return {
    app, db, call,
    /** Two new schools for each test. Emptying every table instead would take most of the run time. */
    async reset() {
      run += 1;
      mailer.sent.length = 0;
      const seed = (key: string) => seedSchool(db, {
        subdomain: `${key}${file}-${run}`, name: `School ${key.toUpperCase()}`, ownDomain: domain(key), emailDomain: `${key}.example`, passwordHash,
      });
      const [a, b] = await Promise.all([seed("a"), seed("b")]);
      schoolIds = [a.schoolId, b.schoolId];
      return { a, b };
    },
    login: (school: string, key: string, audience: "SCHOOL_APP" | "OWNER_PORTAL", o: { password?: string; ip?: string } = {}) =>
      call("POST", "/auth/login", {
        ip: o.ip,
        body: { school: { host: `portal.${domain(school)}` }, audience, email: `${key}@${school}.example`, password: o.password ?? PASSWORD },
      }),
    /** Runs the waiting email jobs the way the worker does, and returns the messages. */
    async mail() {
      for (const schoolId of schoolIds) {
        for (const job of await boss.findJobs<EmailJob>("email", { data: { schoolId }, queued: true })) {
          await mailer.handle(job.data);
          await boss.deleteJob("email", job.id);
        }
      }
      return mailer.sent.splice(0);
    },
    async stop() {
      await app.close();
    },
  };
}
export type Api = Awaited<ReturnType<typeof startApi>>;

export const codeFor = (secret: string, offset = 0) =>
  new TOTP({ secret: Secret.fromBase32(secret) }).generate({ timestamp: Date.now() + offset * 30_000 });

/** Logs an owner in for the first time: password, then two-step set-up. */
export async function ownerLogin(api: Api, school: string) {
  const { body: first } = await api.login(school, "owner", "OWNER_PORTAL");
  const { body: setup } = await api.call("POST", "/auth/two-step/setup", { body: { challenge: first.challenge } });
  const done = await api.call("POST", "/auth/two-step/confirm", { body: { challenge: first.challenge, code: codeFor(setup.secret) } });
  return { secret: setup.secret as string, backupCodes: done.body.backupCodes as string[], ...done.body.tokens } as {
    secret: string; backupCodes: string[]; accessToken: string; refreshToken: string;
  };
}
export const tokenIn = (text: string) => /#token=(\S+)/.exec(text)![1]!;
