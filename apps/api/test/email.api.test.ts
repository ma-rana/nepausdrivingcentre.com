import { randomInt } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../src/auth/secrets";
import { readEnv } from "../src/env";
import { Mailer } from "../src/jobs/mailer";
import { api, a, inA, useLessons } from "./lessons";

useLessons();
const SECRET = "x".repeat(40), message = { to: "student1@a.example", subject: "Hello", text: "Your lesson" };
const ok = () => Response.json({ data: { succeeded: 1, failed: 0, failures: [] } });
let main: () => Response | Promise<Response>, backup: () => Response, calls: { host: string; headers: Record<string, string>; body: any }[], mailer: Mailer, logged: string[];
const setUp = (keys = {}) => { mailer = new Mailer({ ...(api.app.get(Mailer) as any).env, EMAIL_TRANSPORT: "provider", EMAIL_FROM: "School <no-reply@s.example>", RESEND_API_KEY: "main-key", SMTP2GO_API_KEY: "backup-key", ...keys }, api.db, null as any); (mailer as any).log = { warn: (t: string) => logged.push(t) }; };

beforeEach(() => {
  calls = []; logged = []; main = () => Response.json({ id: "1" }); backup = ok;
  const real = fetch;
  vi.stubGlobal("fetch", async (url: string, init: any) => {
    const { host } = new URL(url);
    if (host === "127.0.0.1") return real(url, init);
    calls.push({ host, headers: init.headers, body: JSON.parse(init.body) });
    return host === "api.resend.com" ? main() : backup();
  });
  setUp();
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const hosts = () => calls.filter((c) => (c.body.to as string[])[0] === message.to).map((c) => c.host);
const MAIN = "api.resend.com", BACKUP = "au-api.smtp2go.com";

describe("sending email", () => {
  it("uses Resend, and leaves the backup alone", async () => {
    await mailer.deliver(message, "once");
    expect(calls).toEqual([{ host: MAIN, headers: expect.objectContaining({ authorization: "Bearer main-key", "idempotency-key": "once" }), body: { from: "School <no-reply@s.example>", to: [message.to], subject: "Hello", text: "Your lesson" } }]);
  });
  it.each([
    ["refuses", () => new Response("{}", { status: 429 })],
    ["breaks", () => new Response("<html>", { status: 502 })],
    ["has reached its daily limit", () => Response.json({ name: "daily_quota_exceeded", message: message.to }, { status: 429 })],
    ["does not answer", () => Promise.reject(new DOMException("late", "TimeoutError"))],
  ])("uses the backup once when Resend %s, with no address in the log", async (_, answer) => {
    main = answer;
    await mailer.deliver(message, "once");
    expect(hosts()).toEqual([MAIN, BACKUP]);
    expect(calls[1]).toMatchObject({ headers: { "x-smtp2go-api-key": "backup-key" }, body: { sender: "School <no-reply@s.example>", text_body: "Your lesson" } });
    expect(logged.join()).not.toContain("@");
  });
  it("fails when both fail, or when there is no backup, so the job tries again later", async () => {
    main = () => new Response("{}", { status: 500 }); backup = () => Response.json({ data: { succeeded: 0, failed: 1, failures: [message.to] } }); // it answers 200 also then
    await expect(mailer.deliver(message)).rejects.toThrow("SMTP2GO did not accept");
    setUp({ SMTP2GO_API_KEY: undefined }); calls = [];
    await expect(mailer.deliver(message)).rejects.toThrow("Resend refused (500)");
    expect(hosts()).toEqual([MAIN]);
  });
  it("a message is marked sent only after a company took it", async () => {
    const { id } = await inA((tx) => tx.notification.create({ data: { schoolId: a.schoolId, userId: a.owner, type: "TEST", title: "T", body: "B", onceKey: "email-test" } as any }));
    const sentAt = async () => (await inA((tx) => tx.notification.findFirstOrThrow({ where: { schoolId: a.schoolId, id } }))).sentAt;
    main = backup = () => new Response("{}", { status: 500 });
    await expect(mailer.notify({ schoolId: a.schoolId, notificationId: id })).rejects.toThrow();
    expect(await sentAt()).toBeNull();
    main = () => Response.json({ id: "1" });
    await mailer.notify({ schoolId: a.schoolId, notificationId: id });
    expect(await sentAt()).not.toBeNull();
    expect(calls.findLast((c) => c.host === MAIN)!.headers["idempotency-key"]).toBe(id);
  });
  it("tells the admins once a day, and trouble with that does not fail the email", async () => {
    const email = `backup-${randomInt(1e9)}@admin.example`;
    await api.db.platform.platformAdmin.create({ data: { email, passwordHash: await hashPassword("long-enough-password") } });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2030, 0, randomInt(30_000)) });
    main = () => new Response("{}", { status: 401 });
    await mailer.deliver(message); await mailer.deliver(message);
    expect(calls.filter((c) => c.body.to[0] === email)).toHaveLength(1);
    expect(hosts()).toEqual([MAIN, BACKUP, MAIN, BACKUP]);
    vi.setSystemTime(Date.now() + 86_400_000);
    let n = 0; backup = () => (n++ ? new Response("{}", { status: 429 }) : ok());
    await mailer.deliver(message);
  });
  it("the server does not start without the main key", () => {
    const base = { ...(api.app.get(Mailer) as any).env, ACCESS_TOKEN_SECRET: SECRET, EMAIL_TRANSPORT: "provider", RESEND_API_KEY: undefined };
    expect(() => readEnv(base)).toThrow("RESEND_API_KEY");
    expect(() => readEnv({ ...base, RESEND_API_KEY: "k" })).not.toThrow();
  });
});
