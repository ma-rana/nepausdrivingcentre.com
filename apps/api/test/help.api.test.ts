import { describe, expect, it } from "vitest";
import { hashPassword } from "../src/auth/secrets";
import { codeFor, env, PASSWORD } from "./harness";
import { a, api, as, b, call, inA, owner, student, useLessons } from "./lessons";

useLessons();
let count = 0;
async function team(schoolId = a.schoolId) {
  const email = `help${process.env.VITEST_WORKER_ID}-${++count}-${Date.now()}@topsolves.example`, { subdomain } = await api.db.platform.school.findUniqueOrThrow({ where: { id: schoolId }, select: { subdomain: true } });
  await api.db.platform.platformAdmin.create({ data: { email, passwordHash: await hashPassword(PASSWORD), isTopSolves: true } });
  const { challenge } = (await api.call("POST", "/topsolves/login", { body: { host: `${subdomain}.${env.PLATFORM_DOMAIN}`, email, password: PASSWORD } })).body;
  const { secret } = (await api.call("POST", "/topsolves/two-step/setup", { body: { challenge } })).body;
  return (await api.call("POST", "/topsolves/two-step", { body: { challenge, code: codeFor(secret) } })).body.accessToken as string;
}
const reason = "The owner lost their phone and cannot log in", start = (t: string) => call("POST", "/topsolves/help", { reason }, t);
const find = async (t: string, email = "owner@a.example") => call("POST", "/topsolves/help/find", { email }, t);
const act = (t: string, id: string, action: string) => call("POST", "/topsolves/help/act", { id, action, reason: "They called us" }, t);
const audit = () => api.db.platform.auditLog.findMany({ where: { schoolId: a.schoolId, action: { startsWith: "help." } }, orderBy: { id: "asc" } });
const told = () => inA((tx) => tx.notification.findMany({ where: { schoolId: a.schoolId, type: "SERVICE" }, orderBy: { id: "asc" } }));
const user = (id: string) => inA((tx) => tx.user.findFirstOrThrow({ where: { schoolId: a.schoolId, id } }));

describe("emergency help", () => {
  it("nothing works without it, and only an owner or Topsolves can start it", async () => {
    const t = await team();
    expect((await find(t)).body.code).toBe("HELP_IS_OFF");
    expect((await act(t, a.student1, "END_LOGINS")).body.code).toBe("HELP_IS_OFF");
    for (const token of [student, await as("instructor1")]) expect((await call("POST", "/service/help", { reason }, token)).status).toBe(403);
    for (const path of ["help", "help/find", "help/act", "help/end"]) expect((await call("POST", `/topsolves/${path}`, {}, owner)).status, path).toBe(401);
    expect((await call("POST", "/topsolves/help", { reason: "short" }, t)).status).toBe(400);
  });
  it("tells the owners at once, lasts one hour, and is on once", async () => {
    const t = await team();
    expect((await Promise.all([start(t), start(t)])).map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await told()).toMatchObject([{ title: "Topsolves started emergency help" }]);
    expect((await call("GET", "/service")).body.help).toMatchObject({ by: "TOPSOLVES", reason });
    // An hour later. The log cannot be changed, not even here, so the clock moves instead.
    const { vi } = await import("vitest");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3_601_000 });
    try { expect((await call("GET", "/service", undefined, owner)).status).toBe(401); } finally { vi.useRealTimers(); } // the login ended too
    const { Help } = await import("../src/service/help");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3_601_000 });
    try { expect(await api.app.get(Help).state(a.schoolId)).toBeNull(); } finally { vi.useRealTimers(); }
    expect(await api.app.get(Help).state(a.schoolId)).not.toBeNull();
    expect((await call("GET", "/topsolves/service", undefined, await team(b.schoolId))).body.help).toBeNull();
  });
  it("finds one person by exact email, never of another school, and records the look", async () => {
    const t = await team(); await start(t);
    expect((await find(t)).body.person).toMatchObject({ role: "OWNER", status: "ACTIVE", twoStep: true });
    for (const e of ["owner@b.example", "nobody@a.example"]) expect((await find(t, e)).body.person).toBeNull();
    expect((await find(t, "owner")).status).toBe(400);
    expect((await audit()).filter((r) => r.action === "help.looked")).toHaveLength(3);
    const other = await inA((tx) => tx.user.findFirst({ where: { email: "owner@b.example" } }));
    expect(other).toBeNull();
    const theirs = await api.db.platform.user.findFirstOrThrow({ where: { schoolId: b.schoolId, role: "OWNER" }, select: { id: true } });
    expect((await act(t, theirs.id, "END_LOGINS")).status).toBe(404);
  });
  it("resets two-step together with the password, and the owner gets back in through their own inbox", async () => {
    const t = await team(); await start(t);
    const { id } = (await find(t)).body.person;
    expect((await act(t, id, "RESET_TWO_STEP")).status).toBe(200);
    expect(await user(id)).toMatchObject({ totpSecretEnc: null, totpConfirmedAt: null, passwordHash: "!" });
    expect(await inA((tx) => tx.backupCode.count({ where: { schoolId: a.schoolId, userId: id, usedAt: null } }))).toBe(0);
    expect((await call("GET", "/me", undefined, owner)).status).toBe(401); // logged out everywhere
    expect((await api.login("a", "owner", "OWNER_PORTAL")).status).toBe(401); // the old password alone is not enough
    expect((await act(t, id, "RESET_TWO_STEP")).status).toBe(409);
    expect((await audit()).at(-1)).toMatchObject({ action: "help.reset_two_step", actorType: "PLATFORM_ADMIN", recordId: id, reason: "They called us" });
    expect((await told()).at(-1)!.title).toBe("Topsolves reset the two-step login of an account");
  });
  it("unlocks a locked account only, and cannot do anything else", async () => {
    const t = await team(); await start(t);
    const { id } = (await find(t, "student1@a.example")).body.person;
    expect((await act(t, id, "UNLOCK")).status).toBe(409);
    await inA((tx) => tx.user.updateMany({ where: { schoolId: a.schoolId, id }, data: { status: "LOCKED" } }));
    expect((await act(t, id, "RESET_PASSWORD")).status).toBe(409);
    expect((await act(t, id, "UNLOCK")).status).toBe(200);
    expect((await user(id)).status).toBe("ACTIVE");
    for (const action of ["LOCK", "DELETE", "SET_PASSWORD"]) expect((await act(t, id, action)).status).toBe(400);
    for (const [m, p] of [["GET", "/students"], ["GET", "/reports"], ["PUT", "/settings"], ["POST", "/bookings"], ["GET", "/me"]] as const) expect((await call(m, p, m === "GET" ? undefined : {}, t)).status, p).toBe(401);
  });
  it("stops at once when the owner says so, and then only the owner can allow it again", async () => {
    const t = await team(); await start(t);
    const { id } = (await find(t, "student1@a.example")).body.person;
    expect((await call("POST", "/service/help/end", {})).status).toBe(200);
    expect((await act(t, id, "END_LOGINS")).body.code).toBe("HELP_IS_OFF");
    expect((await start(t)).body.code).toBe("OWNER_STOPPED_HELP");
    expect((await call("POST", "/service/help", { reason: "Please help our instructor" })).status).toBe(200);
    expect((await act(t, id, "END_LOGINS")).status).toBe(200);
    expect((await call("POST", "/topsolves/help/end", {}, t)).status).toBe(200);
    expect((await call("POST", "/service/help/end", {})).body.code).toBe("HELP_IS_OFF");
    expect((await audit()).map((r) => r.action)).toEqual(["help.started", "help.looked", "help.ended", "help.allowed", "help.end_logins", "help.ended"]);
  });
  it("Topsolves can start it by itself once in 24 hours, so an owner who is locked out is not worn down", async () => {
    const t = await team(); await start(t);
    expect((await call("POST", "/topsolves/help/end", {}, t)).status).toBe(200);
    expect((await start(t)).body.code).toBe("HELP_USED");
    expect((await call("POST", "/service/help", { reason: "We still need you" })).status).toBe(200);
  });
  it("cannot go around it through the security portal, not even with a row for the school", async () => {
    const email = `side${Date.now()}@topsolves.example`, { ownDomain } = await api.db.platform.school.findUniqueOrThrow({ where: { id: a.schoolId }, select: { ownDomain: true } });
    const { id } = await api.db.platform.platformAdmin.create({ data: { email, passwordHash: await hashPassword(PASSWORD), isTopSolves: true, adminSchools: { create: { schoolId: a.schoolId } } } });
    const login = () => api.call("POST", "/admin/login", { body: { host: `admin.${ownDomain}`, email, password: PASSWORD } });
    expect((await login()).status).toBe(401);
    await api.db.platform.platformAdmin.update({ where: { id }, data: { isTopSolves: false } });
    expect((await login()).status).toBe(200); // the school's own admin still can
  });
  it("a locked owner still gets the message", async () => {
    await inA((tx) => tx.user.updateMany({ where: { schoolId: a.schoolId, role: "OWNER" }, data: { status: "LOCKED" } }));
    await start(await team());
    const [n] = await told();
    expect(n).toMatchObject({ title: "Topsolves started emergency help" });
    const { Mailer } = await import("../src/jobs/mailer"), mailer = api.app.get(Mailer);
    await mailer.notify({ schoolId: a.schoolId, notificationId: n!.id });
    expect(mailer.sent.at(-1)).toMatchObject({ to: "owner@a.example", subject: "Topsolves started emergency help" });
  });
  it("a login that was half finished before the reset is worth nothing after it", async () => {
    const { challenge } = (await api.login("a", "owner", "OWNER_PORTAL")).body, t = await team(); await start(t);
    expect((await act(t, (await find(t)).body.person.id, "RESET_TWO_STEP")).status).toBe(200);
    expect((await api.call("POST", "/auth/two-step/setup", { body: { challenge } })).status).toBe(401);
  });
  it("the owner can allow it while the school is paused", async () => {
    await api.db.platform.school.update({ where: { id: a.schoolId }, data: { status: "PAUSED" }, select: { id: true } });
    expect((await call("POST", "/service/help", { reason: "We cannot log in any more" })).status).toBe(200);
  });
});
