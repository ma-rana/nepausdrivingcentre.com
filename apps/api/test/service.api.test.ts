import { randomUUID } from "node:crypto";
import { FEATURE_NAMES } from "@lms/shared";
import { describe, expect, it } from "vitest";
import { hashPassword } from "../src/auth/secrets";
import { Jobs } from "../src/jobs/jobs";
import { Mailer } from "../src/jobs/mailer";
import { ServiceNews } from "../src/service/service-news";
import { codeFor, env, PASSWORD } from "./harness";
import { a, api, as, at, b, book, call, inA, owner, sale, sell, student, useLessons, x } from "./lessons";

useLessons();
let count = 0;
const host = async (schoolId: string) => `${(await api.db.platform.school.findUniqueOrThrow({ where: { id: schoolId }, select: { subdomain: true } })).subdomain}.${env.PLATFORM_DOMAIN}`;
async function person(isTopSolves = true, schoolId = a.schoolId) {
  const email = `team${process.env.VITEST_WORKER_ID}-${++count}-${Date.now()}@topsolves.example`;
  const { id } = await api.db.platform.platformAdmin.create({ data: { email, passwordHash: await hashPassword(PASSWORD), isTopSolves, ...(isTopSolves ? {} : { adminSchools: { create: { schoolId } } }) } });
  return { id, email };
}
async function team(schoolId = a.schoolId, portal = "topsolves") {
  const who = await person(portal === "topsolves", schoolId), login = await api.call("POST", `/${portal}/login`, { body: { host: await host(schoolId), email: who.email, password: PASSWORD } });
  const { challenge } = login.body, { secret } = (await api.call("POST", `/${portal}/two-step/setup`, { body: { challenge } })).body;
  const done = await api.call("POST", `/${portal}/two-step`, { body: { challenge, code: codeFor(secret) } });
  expect(done.status).toBe(200);
  return { ...who, challenge: challenge as string, token: done.body.accessToken as string };
}
const service = async (token?: string) => (await call("GET", token ? "/topsolves/service" : "/service", undefined, token)).body;
const off = (name: string) => api.db.platform.schoolFeature.upsert({ where: { schoolId_name: { schoolId: a.schoolId, name } }, create: { schoolId: a.schoolId, name, enabled: false }, update: { enabled: false } });
const audit = (action: string, schoolId = a.schoolId) => api.db.platform.auditLog.findMany({ where: { schoolId, action }, orderBy: { id: "asc" } });

describe("the two logins", () => {
  it("do not open each other's pages", async () => {
    const { token, challenge } = await team(), security = await team(a.schoolId, "admin");
    for (const path of ["/me", "/service", "/students", "/dashboard", "/bookings", "/audit-log", "/admin/me", "/admin/overview"]) expect((await call("GET", path, undefined, token)).status, path).toBe(401);
    for (const t of [owner, student, await as("instructor1"), security.token, challenge]) {
      for (const [method, path] of [["GET", "service"], ["GET", "checklist"], ["PUT", "features"], ["PUT", "plan"], ["PUT", "limits"], ["PUT", "status"], ["POST", "invoices"], ["POST", "invoices/step"], ["POST", "requests/answer"], ["POST", "checklist"], ["PUT", "checklist"]] as const) {
        expect((await call(method, `/topsolves/${path}`, method === "GET" ? undefined : {}, t)).status, path).toBe(401);
      }
    }
    for (const t of [student, await as("instructor1")]) expect((await call("GET", "/service", undefined, t)).status).toBe(403);
  });
  it("an admin of one school is not Topsolves, and a removed person stops at once", async () => {
    const local = await person(false);
    expect((await api.call("POST", "/topsolves/login", { body: { host: await host(a.schoolId), email: local.email, password: PASSWORD } })).status).toBe(401);
    const { token, id } = await team();
    expect((await service(token)).school.name).toBe("School A");
    await api.db.platform.platformAdmin.update({ where: { id }, data: { isTopSolves: false } });
    expect((await call("GET", "/topsolves/service", undefined, token)).status).toBe(401);
    const two = await team();
    await call("POST", "/topsolves/logout", {}, two.token);
    expect((await call("GET", "/topsolves/service", undefined, two.token)).status).toBe(401);
  });
});

describe("switches", () => {
  it("Topsolves switches a feature off and on, the API obeys, and the school next door is not touched", async () => {
    const { token, id } = await team(), send = () => call("POST", "/announcements", { id: randomUUID(), title: "Hello", body: "Text for everyone", branchId: null });
    expect((await call("PUT", "/topsolves/features", { name: "ANNOUNCEMENTS", on: false }, token)).status).toBe(200);
    expect((await send()).body.code).toBe("FEATURE_OFF");
    expect((await call("GET", "/me")).body.off).toEqual(["ANNOUNCEMENTS"]);
    expect((await service()).features.find((f: any) => f.name === "ANNOUNCEMENTS")).toMatchObject({ on: false });
    expect(await api.db.platform.schoolFeature.count({ where: { schoolId: b.schoolId } })).toBe(0);
    await call("PUT", "/topsolves/features", { name: "ANNOUNCEMENTS", on: true }, token);
    expect((await call("GET", "/me")).body.off).toEqual([]);
    expect(await audit("feature.switched")).toMatchObject([{ actorType: "PLATFORM_ADMIN", actorId: id, before: { on: true }, after: { on: false } }, { before: { on: false }, after: { on: true } }]);
  });
  it("a feature with a last day ends by itself; a past day and an unknown name are refused", async () => {
    const { token } = await team(), put = (body: object) => call("PUT", "/topsolves/features", body, token);
    expect((await put({ name: "DATA_EXPORT", on: true, endsOn: "2020-01-01" })).body.code).toBe("DATE_PAST");
    expect((await put({ name: "FREE_CARS", on: true })).status).toBe(400);
    expect((await put({ name: "DATA_EXPORT", on: true, endsOn: "2040-02-01" })).status).toBe(200);
    expect((await service()).features.find((f: any) => f.name === "DATA_EXPORT")).toEqual({ name: "DATA_EXPORT", on: true, endsOn: "2040-02-01" });
    await api.db.platform.schoolFeature.updateMany({ where: { schoolId: a.schoolId }, data: { endsAt: new Date(Date.now() - 1000) } });
    expect((await call("GET", "/me")).body.off).toEqual(["DATA_EXPORT"]);
  });
  it("cards, services and a second branch are refused", async () => {
    for (const f of ["CARD_PAYMENTS", "SERVICES", "MULTI_BRANCH"]) await off(f);
    expect((await call("POST", "/cards/connect", {})).body.code).toBe("FEATURE_OFF");
    expect((await call("POST", "/checkout", { id: randomUUID(), productId: x.pack, priceCents: 50_000 }, student)).status).toBeGreaterThanOrEqual(400);
    expect((await call("POST", "/payments/manual", sale(a.student1, { productId: x.test, priceCents: 30_000 }))).body.code).toBe("FEATURE_OFF");
    expect((await call("GET", "/products", undefined, student)).body.items.every((p: any) => p.type === "PACKAGE")).toBe(true);
    expect((await call("GET", "/products")).body.items.some((p: any) => p.type !== "PACKAGE")).toBe(true); // nothing is lost
    await sell(); // a package still sells
    expect((await call("POST", "/branches", { name: "New", city: "Perth", phone: "", email: "", address: "", state: "WA", copyFrom: null })).body.code).toBe("FEATURE_OFF");
    expect((await call("POST", `/branches/${a.melbourne}/active`, { active: true })).status).toBe(200); // the ones that are open stay open
  });
  it("late fees and approval stop counting, and the school's own choice stays saved", async () => {
    await call("PUT", "/settings", { branchId: null, values: { lateChoice: "CHARGE_FEE", lateFeeCents: 2500, approveBookings: true } });
    await off("LATE_FEE"); await off("BOOKING_APPROVAL");
    await sell();
    const { body } = await book(at(4, "09:00"), { token: student });
    expect((await call("GET", `/bookings/${body.id}`)).body.status).toBe("CONFIRMED");
    expect(await inA((tx) => tx.booking.findFirstOrThrow({ where: { schoolId: a.schoolId, id: body.id } }))).toMatchObject({ policy: { lateChoice: "USE_SESSION" } });
    expect((await call("GET", "/settings")).body.values).toMatchObject({ lateChoice: "CHARGE_FEE", approveBookings: true });
    expect((await call("PUT", "/settings", { branchId: null, values: { lateChoice: "CHARGE_FEE", lessonMinutes: 60 } })).status).toBe(200); // no change, so nothing to refuse
    await call("PUT", "/settings", { branchId: null, values: { lateChoice: "NOTHING", approveBookings: false } });
    for (const values of [{ lateChoice: "CHARGE_FEE" }, { approveBookings: true }]) expect((await call("PUT", "/settings", { branchId: null, values })).body.code).toBe("FEATURE_OFF");
  });
  it("cards, quiz and sketches disappear, and the lesson can still be finished", async () => {
    const { schoolId } = a, teacher = await as("instructor1"), publishedAt = new Date();
    const skill = await inA((tx) => tx.skill.create({ data: { schoolId, name: "Parking", position: 0 } }));
    const card = await inA((tx) => tx.lessonCard.create({ data: { schoolId, skillId: skill.id, goal: "g", steps: ["s"], commonMistake: "m", safetyCheck: "c", stateNotes: { WA: "" }, publishedAt } }));
    const question = await inA((tx) => tx.question.create({ data: { schoolId, skillId: skill.id, states: ["WA"], text: "q", answers: [{ text: "a", correct: true }, { text: "b", correct: false }], explanation: "e", publishedAt } }));
    await sell();
    const { id } = (await book(at(4, "09:00"))).body, kit = async () => (await call("GET", `/bookings/${id}/kit`, undefined, teacher)).body;
    expect(await kit()).toMatchObject({ sketches: true, cards: [{ id: card.id }], questions: [{ id: question.id }] });
    for (const f of ["LESSON_CARDS", "SESSION_QUIZ", "SKETCH_PHOTOS"]) await off(f);
    expect(await kit()).toMatchObject({ sketches: false, cards: [], questions: [], skills: [{ name: "Parking" }] });
    expect((await call("GET", "/lesson-cards", undefined, student)).body).toMatchObject({ cards: [], questions: [], nextCardId: null });
    expect((await call("POST", `/lesson-cards/${card.id}/read`, {}, student)).body.code).toBe("FEATURE_OFF");
    expect((await call("POST", "/questions", { skillId: skill.id, state: "WA", text: "x?", right: "a", wrong: ["b"], explanation: "x" })).body.code).toBe("FEATURE_OFF");
    // The phone had already loaded the quiz.
    await inA((tx) => tx.$executeRaw`UPDATE bookings SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour', blocked_from = now() - interval '2 hours', blocked_to = now() - interval '1 hour' WHERE id = ${id}::uuid`);
    const done = await call("POST", `/bookings/${id}/finish`, { startedAt: new Date().toISOString(), ratings: [{ skillId: skill.id, rating: 2 }], quiz: { skipped: false, questions: [{ id: question.id, answer: "a" }] } }, teacher);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(await inA((tx) => tx.sessionQuiz.count({ where: { schoolId } }))).toBe(0);
    expect((await call("GET", `/bookings/${id}/report`, undefined, student)).body.report).toMatchObject({ quiz: [], hasSketch: false, sketches: false });
    expect((await call("PUT", `/bookings/${id}/sketch`, {}, teacher)).body.code).toBe("FEATURE_OFF");
    expect(await inA((tx) => tx.lessonCard.count({ where: { schoolId } }))).toBe(1);
  });
});

describe("plan, limits and status", () => {
  it("a new plan and a raised limit count at once, and an empty limit is the plan's again", async () => {
    const { token } = await team(), put = (path: string, body: object) => call("PUT", `/topsolves/${path}`, body, token), of = async (name: string) => (await service()).usage.find((u: any) => u.name === name);
    await put("limits", { name: "BRANCHES", value: 7, endsOn: "2040-01-31" });
    expect(await of("BRANCHES")).toMatchObject({ max: 7, standard: 3, endsOn: "2040-01-31" });
    await put("limits", { name: "BRANCHES", value: null });
    expect(await of("BRANCHES")).toMatchObject({ max: 3, endsOn: null });
    const code = `T${randomUUID().slice(0, 8)}`;
    await api.db.platform.plan.create({ data: { code, name: "Test", monthlyCents: 100, maxInstructors: 9, maxActiveStudents: 9, maxBranches: 9 } });
    expect((await put("plan", { code })).status).toBe(200);
    expect(await of("BRANCHES")).toMatchObject({ max: 9 });
    expect((await put("plan", { code: "NOPE" })).body.code).toBe("PLAN_NOT_FOUND");
    expect((await put("limits", { name: "BRANCHES", value: -1 })).status).toBe(400);
  });
  it("a paused school is read-only but can still ask; closing is not possible here", async () => {
    const { token } = await team(), put = (status: string, reason = "Not paid") => call("PUT", "/topsolves/status", { status, reason }, token);
    expect((await put("PAUSED", "")).status).toBe(400);
    expect((await put("CLOSED")).status).toBe(400);
    expect((await put("PAUSED")).status).toBe(200);
    expect((await put("PAUSED")).status).toBe(409);
    expect((await call("PUT", "/settings", { branchId: null, values: { lessonMinutes: 45 } })).body.code).toBe("SCHOOL_PAUSED");
    expect((await call("POST", "/service/requests", { feature: null, message: "We have paid now" })).status).toBe(200);
    expect((await service()).school.status).toBe("PAUSED");
    expect((await put("ACTIVE", "Paid")).status).toBe(200);
    expect(await audit("school.status")).toMatchObject([{ reason: "Not paid" }, { reason: "Paid", after: { status: "ACTIVE" } }]);
  });
});

describe("requests", () => {
  it("are asked once, answered once, and each side is told once", async () => {
    const { token, email } = await team();
    await off("ANNOUNCEMENTS");
    const ask = (feature: string | null, message = "We need this") => call("POST", "/service/requests", { feature, message });
    expect((await ask("ANNOUNCEMENTS")).status).toBe(200);
    expect((await ask("ANNOUNCEMENTS")).body.code).toBe("ALREADY_ASKED");
    expect((await ask(null, "x")).status).toBe(400);
    const [r] = (await service(token)).requests, answer = () => call("POST", "/topsolves/requests/answer", { id: r.id, state: "DONE", answer: "It is on now" }, token);
    expect(r).toMatchObject({ feature: "ANNOUNCEMENTS", state: "OPEN", message: "We need this" });
    const both = await Promise.all([answer(), answer()]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect((await service()).requests).toMatchObject([{ state: "DONE", answer: "It is on now" }]);
    expect((await call("POST", "/topsolves/requests/answer", { id: r.id, state: "DONE", answer: "Again" }, (await team(b.schoolId)).token)).status).toBe(404);
    const mailer = api.app.get(Mailer), news = api.app.get(ServiceNews); mailer.sent.length = 0;
    const mine = () => mailer.sent.filter((m) => m.to === email && m.subject === "New request: School A").length;
    await news.run(); // also tells about the other tests' requests
    const first = mine();
    expect(first).toBeGreaterThan(0);
    await news.run();
    expect(mine()).toBe(first);
    const told = await inA((tx) => tx.notification.findMany({ where: { schoolId: a.schoolId, type: "SERVICE" } }));
    expect(told).toMatchObject([{ title: "Topsolves answered your request" }]);
    expect(await api.app.get(Jobs).boss.findJobs("notification", { data: { notificationId: told[0]!.id } })).toHaveLength(1);
    await mailer.notify({ schoolId: a.schoolId, notificationId: told[0]!.id });
    expect(mailer.sent.at(-1)).toMatchObject({ to: "owner@a.example" });
  });
});

describe("invoices of Topsolves", () => {
  it("a draft is private and can be made again; a sent one never changes", async () => {
    const { token } = await team(), post = (path: string, body: object, t = token) => call("POST", `/topsolves/${path}`, body, t), draft = (o = {}) => post("invoices", { month: "2027-01", discountCents: 0, ...o });
    await off("DATA_EXPORT");
    expect((await draft()).status).toBe(200);
    expect((await service()).invoices).toEqual([]);
    expect((await draft({ discountCents: 100 })).status).toBe(400); // no reason
    expect((await draft({ discountCents: 7000, discountReason: "Too much" })).body.code).toBe("DISCOUNT_TOO_BIG");
    expect((await draft({ discountCents: 900, discountReason: "First school" })).status).toBe(200);
    const [i] = (await service(token)).invoices;
    expect(i).toMatchObject({ month: "2027-01", amountCents: 6000, sentAt: null });
    expect(i.lines.reduce((sum: number, l: any) => sum + l.cents, 0)).toBe(6000);
    expect(i.lines).toHaveLength(FEATURE_NAMES.length - 1 + 2);
    expect((await post("invoices/step", { id: i.id, step: "PAID" })).status).toBe(409); // not sent yet
    expect((await post("invoices/step", { id: i.id, step: "SEND" }, (await team(b.schoolId)).token)).status).toBe(404);
    expect((await Promise.all([1, 2].map(() => post("invoices/step", { id: i.id, step: "SEND" })))).map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await draft()).body.code).toBe("ALREADY_SENT");
    expect((await service()).invoices).toMatchObject([{ id: i.id, amountCents: 6000, paidAt: null }]);
    expect((await post("invoices/step", { id: i.id, step: "PAID" })).status).toBe(200);
    // Free for now: nothing to pay is settled when it is sent.
    await draft({ month: "2027-02", discountCents: 6900, discountReason: "First school" });
    const free = (await service(token)).invoices[0];
    await post("invoices/step", { id: free.id, step: "SEND" });
    expect((await service()).invoices[0]).toMatchObject({ amountCents: 0, paidAt: expect.any(String) });
  });
});

describe("the project and the system", () => {
  it("Topsolves plans and hands over, and only the owner approves", async () => {
    const { token } = await team(), put = (body: object, t = token) => call("PUT", "/topsolves/checklist", body, t);
    await call("POST", "/topsolves/checklist", { side: "TOP_SOLVES", title: "New design" }, token);
    const [item] = (await call("GET", "/topsolves/checklist", undefined, token)).body.items.filter((i: any) => i.title === "New design");
    expect((await put({ id: item.id, status: "DONE", plannedFor: null })).status).toBe(409);
    expect((await put({ id: item.id, status: "READY_TO_CHECK", plannedFor: "2027-03-01" })).status).toBe(200);
    expect((await put({ id: item.id, status: "IN_PROGRESS", plannedFor: null }, (await team(b.schoolId)).token)).status).toBe(404);
    expect((await call("POST", `/checklist/${item.id}/status`, { status: "DONE" })).status).toBe(200);
  });
  it("shows counts and health, and no student", async () => {
    const { token } = await team();
    await api.db.withoutSchool.webhookEvent.create({ data: { provider: "backup", eventId: randomUUID() } });
    const v = await service(token);
    expect(v.health.lastBackupAt).toEqual(expect.any(String));
    expect(v.server.diskFreePercent).toBeGreaterThan(0);
    expect(v.usage).toHaveLength(3);
    expect(JSON.stringify(v)).not.toMatch(/student1|@a\.example/);
    expect((await api.call("GET", `/schools/public?host=${await host(a.schoolId)}`)).body.ownDomain).toBe(true);
  });
});
