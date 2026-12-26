import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Alerts } from "../src/admin/alerts";
import { hashPassword } from "../src/auth/secrets";
import { Mailer } from "../src/jobs/mailer";
import { codeFor, PASSWORD } from "./harness";
import { a, api, as, at, b, book, call, inA, intoPast, owner, sale, sell, student, today, useLessons, x } from "./lessons";

useLessons();
const month = () => ({ from: today(), to: today() });
const report = async (more = "") => (await call("GET", `/reports?from=${today()}&to=${today()}${more}`)).body;
const exported = async (what: string, token = owner) => call("POST", "/exports", { what, ...month() }, token);

describe("dashboard, reports and exports", () => {
  it("counts lessons, money in, money back and what is still owed", async () => {
    await sell();
    const [payment] = (await call("GET", `/students/${a.student1}/payments`)).body.items;
    const done = (await book(at(4, "09:00"))).body.id, missed = (await book(at(5, "09:00"))).body.id;
    await intoPast(done, 5); await intoPast(missed, 400);
    await inA(async (tx) => { const w = { schoolId: a.schoolId }; await tx.booking.updateMany({ where: { ...w, id: done }, data: { status: "COMPLETED" } }); await tx.booking.updateMany({ where: { ...w, id: missed }, data: { status: "NO_SHOW" } }); });
    await call("POST", `/payments/${payment.id}/refund`, { id: randomUUID(), amountCents: 10_000, minutes: 480, reason: "x" });
    const r = await report();
    expect(r).toMatchObject({ refundsCents: 10_000, totalCents: 40_000, unused: [], revenue: [{ sold: 1, cents: 50_000 }] });
    expect(r.instructors[0]).toMatchObject({ completed: 1, minutes: 60 });
    await sell(a.student2);
    expect((await report()).unused).toMatchObject([{ minutes: 600, valueCents: 50_000 }]);
    const { weeks } = (await call("GET", "/dashboard")).body as { weeks: { from: string; lessons: number }[] };
    expect(weeks).toHaveLength(8);
    for (const [n, w] of weeks.entries()) { expect(new Date(w.from).getUTCDay()).toBe(1); if (n) expect(Date.parse(w.from) - Date.parse(weeks[n - 1]!.from)).toBe(7 * 86_400_000); }
    expect(weeks.reduce((sum, w) => sum + w.lessons, 0)).toBe(1); // the lesson that was done, not the one that was missed
    expect((await call("GET", "/dashboard")).body.month).toMatchObject({ revenueCents: 90_000, newStudents: expect.any(Number) });
    expect(await report(`&branchId=${b.perth}`)).toMatchObject({ totalCents: 0, instructors: [], unused: [] });
    expect((await call("GET", `/reports?from=2024-01-01&to=${today()}`)).status).toBe(400);
    for (const token of [student, await as("instructor1")]) for (const path of ["/dashboard", `/reports?from=${today()}&to=${today()}`]) expect((await call("GET", path, undefined, token)).status).toBe(403);
  });
  it("every export leaves a trace, and a spreadsheet cannot be tricked", async () => {
    await inA((tx) => tx.user.updateMany({ where: { schoolId: a.schoolId, email: "student1@a.example" }, data: { name: '=HYPERLINK("http://bad","x")' } }));
    const { body } = await exported("STUDENTS");
    expect(body.csv).toContain(`"'=HYPERLINK(""http://bad"",""x"")"`);
    expect(body.csv).not.toContain("b.example");
    const event = await inA((tx) => tx.auditLog.findFirst({ where: { schoolId: a.schoolId, action: "data.exported" } }));
    expect(event?.after).toEqual({ what: "STUDENTS", rows: 3 });
    for (const what of ["BOOKINGS", "PAYMENTS", "UNUSED_CREDIT", "BY_INSTRUCTOR", "REVENUE"]) expect((await exported(what)).status).toBe(200);
    expect((await exported("STUDENTS", student)).status).toBe(403);
    await api.db.platform.schoolFeature.create({ data: { schoolId: a.schoolId, name: "DATA_EXPORT", enabled: false } });
    expect((await exported("STUDENTS")).body.code).toBe("FEATURE_OFF");
  });
});

describe("announcements", () => {
  const send = (more = {}, token = owner) => call("POST", "/announcements", { id: randomUUID(), branchId: null, title: "Closed on Friday", body: "No lessons on Friday.", ...more }, token);
  it("reach each student of the branch once, and nobody who turned them off", async () => {
    const id = randomUUID(), sent = await Promise.all([send({ id }), send({ id })]);
    expect(sent.map((s) => s.body.people)).toEqual([3, 3]);
    expect(await inA((tx) => tx.notification.count({ where: { schoolId: a.schoolId, type: "ANNOUNCEMENT" } }))).toBe(3);
    expect((await call("PUT", "/me/messages", { announcements: false }, student)).status).toBe(200);
    expect((await call("GET", "/me/messages", undefined, student)).body).toEqual({ announcements: false });
    expect((await send()).body.people).toBe(2);
    expect((await send({ branchId: b.perth })).status).toBe(400); // another school's branch
    expect((await send({}, student)).status).toBe(403);
    expect((await call("GET", "/announcements")).body.items).toMatchObject([{ people: 2 }, { people: 3 }]);
  });
});

describe("website information", () => {
  const site = async () => (await api.call("GET", `/schools/site?id=${a.schoolId}`)).body;
  it("shows only what is meant for the public", async () => {
    await inA((tx) => tx.instructor.updateMany({ where: { schoolId: a.schoolId }, data: { licenceNumber: "SECRET-LICENCE" } }));
    await call("PUT", `/branches/${a.perth}/website`, { hours: [{ weekday: 1, open: "08:00", close: "18:00" }], areas: ["Morley"] });
    expect((await site()).team).toEqual([]); // nobody without permission
    await call("PUT", "/website/team", { instructorIds: [a.instructor1] });
    const s = await site(), text = JSON.stringify(s);
    expect(s.branches.find((p: any) => p.areas.length)).toMatchObject({ areas: ["Morley"], hours: [{ weekday: 1 }] });
    expect(s.team).toHaveLength(1);
    for (const secret of ["SECRET-LICENCE", "@a.example", a.schoolId, a.instructor1, "stripe", "student"]) expect(text).not.toContain(secret);
    expect((await call("PUT", "/website/team", { instructorIds: [b.instructor1] })).status).toBe(400);
    await inA((tx) => tx.product.updateMany({ where: { schoolId: a.schoolId }, data: { visible: false } }));
    expect((await site()).branches.flatMap((p: any) => p.products)).toEqual([]);
  });
  it("the owner changes a price alone, and the admin sees who did it", async () => {
    const product = (await call("GET", "/products")).body.items.find((p: any) => p.id === x.pack), { id: _, type: _t, branchId: _b, ...fields } = product;
    expect((await call("PUT", `/products/${x.pack}`, { ...fields, priceCents: 60_000 })).status).toBe(200);
    expect(JSON.stringify(await site())).toContain("60000");
    const admin = await adminLogin(), log = (await call("GET", "/admin/audit-log", undefined, admin.token)).body.items, entry = log.find((e: any) => e.action === "product.changed");
    expect(entry).toMatchObject({ actorType: "USER", actorId: expect.any(String), recordId: x.pack });
    expect(JSON.stringify([entry.before, entry.after])).toContain("60000");
  });
});

let count = 0;
async function newAdmin(schoolId = a.schoolId) {
  const email = `admin${process.env.VITEST_WORKER_ID}-${++count}-${Date.now()}@admins.example`;
  const admin = await api.db.platform.platformAdmin.create({ data: { email, passwordHash: await hashPassword(PASSWORD), adminSchools: { create: { schoolId } } } });
  return { id: admin.id, email };
}
const host = async (schoolId = a.schoolId) => `admin.${(await api.db.platform.school.findUniqueOrThrow({ where: { id: schoolId }, select: { ownDomain: true } })).ownDomain}`;
const password = async (email: string, o: { password?: string; schoolId?: string } = {}) => api.call("POST", "/admin/login", { body: { host: await host(o.schoolId), email, password: o.password ?? PASSWORD } });
async function adminLogin() {
  const admin = await newAdmin(), { challenge } = (await password(admin.email)).body, { secret } = (await api.call("POST", "/admin/two-step/setup", { body: { challenge } })).body;
  const done = await api.call("POST", "/admin/two-step", { body: { challenge, code: codeFor(secret) } });
  expect(done.status).toBe(200);
  return { ...admin, secret: secret as string, challenge, token: done.body.accessToken as string };
}
const get = (path: string, token: string) => call("GET", `/admin/${path}`, undefined, token);

describe("the security portal", () => {
  it("is closed to everyone from the school, and an admin's login opens nothing else", async () => {
    const admin = await adminLogin();
    for (const token of [owner, student, await as("instructor1")]) for (const path of ["me", "overview", "security-events", "audit-log", `account?id=${a.student1}`]) expect((await get(path, token)).status).toBe(401);
    for (const path of ["/me", "/students", "/dashboard", "/audit-log", "/bookings"]) expect((await call("GET", path, undefined, admin.token)).status).toBe(401);
    expect((await password("owner@a.example")).status).toBe(401);
  });
  it("needs the right school, the password and a code that works once", async () => {
    const admin = await adminLogin();
    expect((await password(admin.email, { schoolId: b.schoolId })).status).toBe(401); // an admin of another school
    expect((await password(admin.email, { password: "wrong-password" })).status).toBe(401);
    const again = (await password(admin.email)).body;
    expect(again.next).toBe("TWO_STEP");
    expect((await api.call("POST", "/admin/two-step/setup", { body: { challenge: again.challenge } })).status).toBe(409); // cannot be replaced
    expect((await api.call("POST", "/admin/two-step", { body: { challenge: again.challenge, code: codeFor(admin.secret) } })).status).toBe(401); // used already
    expect((await api.call("POST", "/admin/two-step", { body: { challenge: again.challenge, code: codeFor(admin.secret, 1) } })).status).toBe(200);
    expect((await call("GET", "/admin/me", undefined, again.challenge)).status).toBe(401); // half a login is no login
  });
  it("stops at once after logging out, a new password or being removed", async () => {
    const [one, two, three] = [await adminLogin(), await adminLogin(), await adminLogin()];
    await call("POST", "/admin/logout", {}, one.token);
    await api.db.platform.platformAdmin.update({ where: { id: two.id }, data: { passwordHash: "changed" } });
    await api.db.platform.platformAdmin.update({ where: { id: three.id }, data: { status: "DISABLED" } });
    for (const { token } of [one, two, three]) expect((await get("me", token)).status).toBe(401);
  });
  it("shows ids and never names, unless the owner allows it, and each look is recorded", async () => {
    const admin = await adminLogin(), user = await inA((tx) => tx.user.findFirstOrThrow({ where: { schoolId: a.schoolId, email: "student1@a.example" } }));
    await call("POST", "/credits/adjust", { id: randomUUID(), studentId: a.student1, minutes: 60, reason: `Gift for ${user.name}` });
    for (const path of ["overview", "security-events", "audit-log", `account?id=${user.id}`]) { const text = JSON.stringify((await get(path, admin.token)).body); expect(text).not.toContain(user.name); expect(text).not.toContain(".example"); }
    expect((await get(`account?id=${user.id}`, admin.token)).body).toMatchObject({ role: "STUDENT", person: null });
    expect((await call("GET", "/support")).body.admins).toEqual([{ id: admin.id, email: admin.email }]);
    expect((await call("POST", "/support", { adminId: (await newAdmin(b.schoolId)).id, hours: 2, reason: "help" })).status).toBe(400);
    expect((await call("POST", "/support", { adminId: admin.id, hours: 2, reason: "help" })).status).toBe(200);
    expect((await get(`account?id=${user.id}`, admin.token)).body.person).toMatchObject({ name: user.name });
    expect(await inA((tx) => tx.auditLog.count({ where: { schoolId: a.schoolId, action: "support.viewed", actorId: admin.id } }))).toBe(1);
    const [access] = (await call("GET", "/support")).body.access;
    expect((await call("POST", "/support/end", { id: access.id })).status).toBe(200);
    expect((await get(`account?id=${user.id}`, admin.token)).body.person).toBeNull();
  });
  it("locks, unlocks, ends logins and forces a new password, only in its own school", async () => {
    const admin = await adminLogin(), [mine, theirs] = await Promise.all([a, b].map((s) => api.db.inSchool(s.schoolId, (tx) => tx.user.findFirstOrThrow({ where: { schoolId: s.schoolId, role: "STUDENT", email: { startsWith: "student1@" } } }))));
    const act = (action: string, id = mine!.id) => call("POST", "/admin/account", { id, action, reason: "test" }, admin.token);
    expect((await act("LOCK", theirs!.id)).status).toBe(404);
    expect((await get(`account?id=${theirs!.id}`, admin.token)).status).toBe(404);
    expect((await act("LOCK")).status).toBe(200);
    expect((await call("GET", "/me", undefined, student)).status).toBe(401);
    expect((await api.login("a", "student1", "SCHOOL_APP")).status).toBe(401);
    expect((await act("LOCK")).status).toBe(409);
    expect((await act("UNLOCK")).status).toBe(200);
    const token = await as("student1");
    expect((await act("END_LOGINS")).status).toBe(200);
    expect((await call("GET", "/me", undefined, token)).status).toBe(401);
    expect((await act("FORCE_RESET")).status).toBe(200);
    expect((await api.login("a", "student1", "SCHOOL_APP")).status).toBe(401);
    expect((await api.mail()).some((m) => m.to === mine!.email && /password/i.test(m.subject))).toBe(true);
    expect(await inA((tx) => tx.auditLog.count({ where: { schoolId: a.schoolId, actorType: "PLATFORM_ADMIN", actorId: admin.id } }))).toBe(4);
  });
  it("emails its admins once about too many attempts and a large export", async () => {
    const admin = await newAdmin(), other = await newAdmin(b.schoolId), mailer = api.app.get(Mailer);
    for (let i = 0; i < 7; i++) await api.login("a", "student2", "SCHOOL_APP", { password: "wrong-password" });
    await inA(async (tx) => { for (const rows of [2, 500]) await tx.securityEvent.create({ data: { schoolId: a.schoolId, type: "EXPORT", success: true, detail: { rows } } }); });
    mailer.sent.length = 0;
    await api.app.get(Alerts).run(); await api.app.get(Alerts).run();
    expect(mailer.sent.filter((m) => m.to === admin.email).map((m) => m.text.split(".")[0]).sort()).toEqual(["A large export of the school's data", "Too many failed logins"]);
    expect(mailer.sent.some((m) => m.to === other.email)).toBe(false);
  });
});
