import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { env, PASSWORD } from "./harness";
import { a, api, b, useLessons } from "./lessons";

useLessons();
const tsx = createRequire(import.meta.url).resolve("tsx/cli"), script = fileURLToPath(new URL("../scripts/school-domain.ts", import.meta.url));
const run = (...args: string[]) => {
  const r = spawnSync(process.execPath, [tsx, script, ...args], { encoding: "utf8", cwd: fileURLToPath(new URL("..", import.meta.url)), env: { ...process.env, ...Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])) } });
  return { ok: r.status === 0, text: r.stdout + r.stderr };
};
const school = (id: string) => api.db.platform.school.findUniqueOrThrow({ where: { id }, select: { subdomain: true, ownDomain: true } });
const audits = () => api.db.platform.auditLog.count({ where: { schoolId: a.schoolId, action: "school.domain" } });
const login = async (host: string) => (await api.call("POST", "/auth/login", { body: { school: { host }, audience: "OWNER_PORTAL", email: "owner@a.example", password: PASSWORD } })).status;

it("connects the domain once, and the owner can log in there", async () => {
  const { subdomain } = await school(a.schoolId), domain = `${subdomain}.example.com`;
  expect(await login(`portal.${domain}`)).toBe(404);
  const first = run(subdomain, domain);
  expect(first.text).toContain(`https://portal.${domain}`);
  expect(run(subdomain, domain).ok).toBe(true); // again changes nothing
  expect(await audits()).toBe(1);
  expect(await login(`portal.${domain}`)).toBe(200);
  expect(await login(`${subdomain}.${env.PLATFORM_DOMAIN}`)).toBe(200); // the Topsolves address keeps working
}, 30_000);

it("refuses a portal address, a Topsolves address and another school's domain", async () => {
  const { subdomain, ownDomain } = await school(a.schoolId), other = (await school(b.schoolId)).ownDomain!;
  await api.db.platform.school.update({ where: { id: b.schoolId }, data: { ownDomain: `${other}.example.com` }, select: { id: true } });
  for (const [bad, why] of [["portal.example.com", "Give the domain alone"], ["https://example.com", "Give the domain alone"], [`x.${env.PLATFORM_DOMAIN}`, "Topsolves address"], [`${other}.example.com`, "Unique constraint"]] as const) {
    const r = run(subdomain, bad);
    expect(r.ok, bad).toBe(false);
    expect(r.text).toContain(why);
  }
  expect((await school(a.schoolId)).ownDomain).toBe(ownDomain);
  expect(await audits()).toBe(0);
}, 30_000);
