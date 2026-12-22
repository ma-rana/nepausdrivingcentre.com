import { randomUUID } from "node:crypto";
import { addDays, branchTimeToUtc, branchToday, scopeFor, type Permission } from "@lms/shared";
import { DiscoveryService, MetadataScanner, ModulesContainer } from "@nestjs/core";
import { RequestMethod } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { RULE } from "../src/auth/access";
import { LessonMessages } from "../src/booking/messages";
import { Bookings } from "../src/booking/bookings.service";
import { Jobs } from "../src/jobs/jobs";
import { Mailer } from "../src/jobs/mailer";
import { a, account, api, as, at, b, book, call, inA, left, owner, sale, sell, setting, student, today, useLessons, x } from "./lessons";

useLessons();

interface Route { method: string; path: string; rule: { kind: string; permission?: Permission } }
function routes(): Route[] {
  return new DiscoveryService(api.app.get(ModulesContainer)).getControllers().flatMap(({ metatype, instance }) => {
    const base = Reflect.getMetadata("path", metatype as object) as string;
    return new MetadataScanner().getAllMethodNames(Object.getPrototypeOf(instance)).flatMap((name) => {
      const handler = instance[name], path = Reflect.getMetadata("path", handler) as string | undefined;
      if (path === undefined) return [];
      const full = `/${[base, path].map((p) => p.replace(/^\/|\/$/g, "")).filter(Boolean).join("/")}`;
      return [{ method: RequestMethod[Reflect.getMetadata("method", handler)]!, path: full, rule: Reflect.getMetadata(RULE, handler) }];
    });
  });
}
const none = "00000000-0000-7000-8000-000000000000";

describe("every endpoint", () => {
  it("needs a login, unless it is public", async () => {
    for (const r of routes().filter((r) => r.rule.kind !== "public")) {
      const res = await api.call(r.method, r.path.replace(/:\w+/g, none), { body: r.method === "GET" ? undefined : {} });
      expect(res.status, `${r.method} ${r.path}`).toBe(401);
    }
  });
  it("refuses a lower role before it looks at anything else", async () => {
    let refused = 0;
    for (const [role, token] of [["STUDENT", student], ["INSTRUCTOR", await as("instructor1")]] as const) {
      for (const r of routes().filter((r) => r.rule.permission && scopeFor(role, r.rule.permission) === "NONE")) {
        const res = await call(r.method, r.path.replace(/:\w+/g, none), r.method === "GET" ? undefined : {}, token);
        expect(res.status, `${role} ${r.method} ${r.path}`).toBe(403);
        refused++;
      }
    }
    expect(refused).toBeGreaterThan(40);
  });

  /** A correct body for every address with an id in it. A new address without a line here fails the test. */
  const reason = "test", period = { fromDate: "2031-01-01", fromTime: "09:00", toDate: "2031-01-02", toTime: "09:00", reason };
  const day = { startsAt: at(5, "10:00"), minutes: 120, testCentre: "Joondalup" };
  const BODY = (): Record<string, [ids: string[], body?: object]> => ({
    "GET /students/:id": [[a.student1]], "GET /students/:id/account": [[a.student1]], "GET /students/:id/bookings": [[a.student1]],
    "PUT /students/:id": [[a.student1], { name: "X", phone: "0400000000", transmission: "AUTOMATIC", emergencyName: "", emergencyPhone: "", guardianName: "", guardianPhone: "", officeNotes: "", under18: false }],
    "POST /students/:id/licence-check": [[a.student1], { expiresOn: "2030-01-01" }], "POST /students/:id/status": [[a.student1], { status: "ON_HOLD" }],
    "PUT /students/:id/placement": [[a.student1], { branchId: b.perth, instructorId: b.instructor1 }],
    "POST /students/:id/addresses": [[a.student1], { label: "Home", street: "1 A St", suburb: "Perth", postcode: "6000" }], "DELETE /students/:id/addresses/:addressId": [[a.student1, x.home1]],
    "GET /instructors/:id": [[a.instructor1]], "GET /instructors/:id/affected-lessons": [[a.instructor1]],
    "PUT /instructors/:id": [[a.instructor1], { name: "X", phone: "0400000000", licenceNumber: "1", licenceExpiresOn: "2035-01-01", bio: "", languages: [], maxActiveStudents: null }],
    "POST /instructors/:id/active": [[a.instructor1], { active: false }], "POST /instructors/:id/move-students": [[a.instructor1], { toInstructorId: b.instructor1 }],
    "PUT /instructors/:id/hours": [[a.instructor1], { days: [{ weekday: 1, ranges: [] }] }], "PUT /instructors/:id/days/:date": [[a.instructor1, "2031-01-01"], { ranges: [] }],
    "POST /instructors/:id/time-off": [[a.instructor1], period], "DELETE /instructors/:id/time-off/:timeOffId": [[a.instructor1, none]],
    "PUT /instructors/:id/areas": [[a.instructor1], { areas: [] }],
    "PUT /vehicles/:id": [[ids.car], { name: "X", registration: "X", transmission: "AUTOMATIC", active: false, registrationExpiresOn: null, insuranceExpiresOn: null }],
    "POST /vehicles/:id/time-off": [[ids.car], period],
    "GET /branches/:id": [[a.perth]], "PUT /branches/:id": [[a.perth], { name: "X", city: "X", phone: "", email: "", address: "" }], "POST /branches/:id/active": [[a.perth], { active: false }],
    "PUT /branches/:id/website": [[a.perth], { hours: [], areas: [] }],
    "POST /branches/:id/learner-rules": [[a.perth], { effectiveFrom: "2031-01-01", logBookWording: "x", requiredHours: 1, nightHours: 1, underAge: 25 }],
    "GET /branches/:id/learner-rules": [[a.perth]],
    "PUT /products/:id": [[x.pack], { name: "X", description: "", priceCents: 1, minutes: 60, expiryDays: null, needsInstructor: false, visible: true }],
    "POST /orders/:id/booking": [[ids.order], day], "PUT /orders/:id/status": [[ids.order], { status: "CANCELLED", reason }],
    "PUT /skills/:id": [[ids.skill], { name: "X", position: 1 }], "PUT /questions/:id": [[ids.question], { skillId: ids.skill, state: "WA", text: "x", right: "a", wrong: ["b"], explanation: "x" }],
    "POST /lesson-cards/:id/check": [[ids.card]], "POST /questions/:id/check": [[ids.question]], "POST /lesson-cards/:id/read": [[ids.card]],
    "GET /bookings/:id/kit": [[ids.booking]], "GET /bookings/:id/report": [[ids.booking]], "GET /bookings/:id/sketch": [[ids.booking]], "PUT /bookings/:id/sketch": [[ids.booking], {}],
    "POST /bookings/:id/finish": [[ids.booking], { startedAt: new Date().toISOString(), ratings: [{ skillId: ids.skill, rating: 1 }] }], "POST /bookings/:id/quiz": [[ids.booking], { questionId: ids.question, answer: "a" }],
    "GET /students/:id/progress": [[a.student1]], "GET /students/:id/payments": [[a.student1]], "GET /payments/:id/refund-preview": [[ids.payment]],
    "POST /payments/:id/refund": [[ids.payment], { id: randomUUID(), amountCents: 100, minutes: 0, reason }],
    "POST /checklist/:id/status": [[ids.item], { status: "DONE" }],
    "POST /late-fees/:id/pay": [[ids.fee], { method: "CASH", paidOn: today() }], "POST /late-fees/:id/waive": [[ids.fee], { reason }],
    "GET /bookings/:id": [[ids.booking]], "GET /bookings/:id/change-preview": [[ids.booking]],
    "POST /bookings/:id/cancel": [[ids.booking], { expected: "FREE", by: "SCHOOL", reason }], "POST /bookings/:id/move": [[ids.booking], { expected: "FREE", by: "SCHOOL", reason, startsAt: at(6, "10:00") }],
    "POST /bookings/:id/approve": [[ids.booking], {}], "POST /bookings/:id/no-show": [[ids.booking], {}], "POST /bookings/:id/complete": [[ids.booking], {}],
  });
  const ids = { car: "", order: "", fee: "", booking: "", item: "", skill: "", card: "", question: "", payment: "" };
  it("another school's records do not exist, even with a correct request, and stay as they were", async () => {
    await sell(); await call("POST", "/payments/manual", sale(a.student1, { productId: x.test, priceCents: 30_000 }));
    ids.booking = (await book(at(4, "09:00"))).body.id;
    await inA(async (tx) => {
      const { schoolId } = a;
      ids.car = (await tx.resource.findFirstOrThrow({ where: { schoolId, instructorId: a.instructor1 } })).id;
      ids.order = (await tx.purchase.findFirstOrThrow({ where: { schoolId, type: "SERVICE" } })).id;
      ids.skill = (await tx.skill.create({ data: { schoolId, name: "x", position: 0 } })).id;
      ids.card = (await tx.lessonCard.create({ data: { schoolId, skillId: ids.skill, goal: "x", steps: ["x"], commonMistake: "x", safetyCheck: "x", stateNotes: { WA: "" }, publishedAt: new Date() } })).id;
      ids.question = (await tx.question.create({ data: { schoolId, skillId: ids.skill, states: ["WA"], text: "x", answers: [{ text: "a", correct: true }, { text: "b", correct: false }], explanation: "x" } })).id;
      ids.payment = (await tx.payment.findFirstOrThrow({ where: { schoolId } })).id;
      ids.item = (await tx.checklistItem.create({ data: { schoolId, side: "TOP_SOLVES", title: "x", position: 0, status: "READY_TO_CHECK" } })).id;
      ids.fee = (await tx.lateFee.create({ data: { schoolId, bookingId: ids.booking, amountCents: 2500 } })).id;
    });
    const picture = () => inA(async (tx) => JSON.stringify([
      await tx.student.findMany(), await tx.user.findMany(), await tx.instructor.findMany(), await tx.resource.findMany(), await tx.branch.findMany(), await tx.product.findMany(), await tx.purchase.findMany(),
      await tx.payment.findMany(), await tx.lateFee.findMany(), await tx.booking.findMany(), await tx.creditEntry.findMany(), await tx.address.findMany(), await tx.timeOff.findMany(), await tx.instructorHours.findMany(),
      await tx.auditLog.findMany(), await tx.learnerRule.findMany(), await tx.checklistItem.findMany(), await tx.refund.findMany(), await tx.invoice.findMany(), await tx.skill.findMany(), await tx.lessonCard.findMany(), await tx.question.findMany(), await tx.lessonCardRead.findMany(), await tx.lessonReport.findMany(),
    ].map((rows) => rows.map((r) => JSON.stringify(r)).sort()))); // the database may return the same rows in another order
    const before = await picture(), { ownerLogin } = await import("./harness"), thief = (await ownerLogin(api, "b")).accessToken, list = BODY();
    // Some things only a student or an instructor may do: then the thief is that person in the other school.
    const app = async (key: string) => (await api.login("b", key, "SCHOOL_APP")).body.tokens.accessToken as string, others = { STUDENT: await app("student1"), INSTRUCTOR: await app("instructor1") };
    const thiefFor = (p?: Permission) => (!p || scopeFor("OWNER", p) !== "NONE" ? thief : others[scopeFor("STUDENT", p) === "NONE" ? "INSTRUCTOR" : "STUDENT"]);
    for (const r of routes().filter((r) => r.path.includes(":") && r.rule.kind !== "public")) {
      const key = `${r.method} ${r.path}`, entry = list[key];
      expect(entry, `add a line for ${key}`).toBeTruthy();
      let n = 0;
      const res = await call(r.method, r.path.replace(/:\w+/g, () => entry![0][n++]!), entry![1], thiefFor(r.rule.permission));
      expect(res.status, `${key} ${JSON.stringify(res.body)}`).toBe(404);
    }
    expect(await picture()).toBe(before);
  });
  it("another student's records do not exist either", async () => {
    await sell(); ids.booking = (await book(at(4, "09:00"))).body.id;
    const other = await as("student2"), list = BODY();
    for (const key of ["GET /students/:id", "GET /students/:id/account", "GET /students/:id/bookings", "POST /students/:id/addresses", "DELETE /students/:id/addresses/:addressId", "GET /bookings/:id", "GET /bookings/:id/change-preview", "POST /bookings/:id/cancel", "POST /bookings/:id/move", "GET /bookings/:id/report", "GET /bookings/:id/sketch", "POST /bookings/:id/quiz", "GET /students/:id/progress", "GET /students/:id/payments"]) {
      const [method, path] = key.split(" ") as [string, string];
      let n = 0;
      expect((await call(method, path.replace(/:\w+/g, () => list[key]![0][n++]!), list[key]![1], other)).status, key).toBe(404);
    }
    expect((await call("GET", `/availability?studentId=${a.student1}`, undefined, other)).status).toBe(404);
    expect((await book(at(5, "09:00"), { token: other })).status).toBe(404);
  });
});

it("a job with one school's id cannot reach another school's records", async () => {
  await sell();
  const { body } = await book(at(4, "09:00"));
  const n = await inA((tx) => tx.notification.findFirstOrThrow({ where: { schoolId: a.schoolId } }));
  const mailer = api.app.get(Mailer); mailer.sent.length = 0;
  await mailer.notify({ schoolId: b.schoolId, notificationId: n.id });
  await api.app.get(LessonMessages).remind({ schoolId: b.schoolId, bookingId: body.id, kind: "FIRST" });
  await expect(api.app.get(Bookings).releaseEnded(b.schoolId, { id: body.id, studentId: a.student1 })).rejects.toThrow();
  expect(mailer.sent).toEqual([]);
  expect((await call("GET", `/bookings/${body.id}`)).body.status).toBe("CONFIRMED");
  expect(await api.db.inSchool(b.schoolId, (tx) => tx.notification.count())).toBe(0);
});

it("the calendar and reminders are right on the day Melbourne's clocks change", async () => {
  const zone = "Australia/Melbourne", noon = (d: string) => branchTimeToUtc(d, "12:00", zone)!.getTime();
  let day = addDays(branchToday(zone), 3);
  while (noon(day) - noon(addDays(day, -1)) === 86_400_000) day = addDays(day, 1); // the next change, whichever it is
  await setting("maxAheadDays", 365);
  const pack = await inA((tx) => tx.product.findFirstOrThrow({ where: { schoolId: a.schoolId, branchId: a.melbourne, type: "PACKAGE" } }));
  await call("POST", "/payments/manual", sale(a.student3, { productId: pack.id }));
  const times = (await call("GET", `/availability?studentId=${a.student3}&from=${day}&days=1&pickupId=${x.home3}`)).body.days[0].times as string[];
  const start = branchTimeToUtc(day, "09:00", zone)!.toISOString();
  expect(times).toContain(start);
  const { status, body } = await call("POST", "/bookings", { studentId: a.student3, startsAt: start, pickupId: x.home3 });
  expect(status).toBe(201);
  const week = (await call("GET", `/bookings?from=${addDays(day, -3)}&days=7`)).body.items;
  expect(week.map((l: any) => l.date)).toEqual([day]);
  expect(await inA((tx) => tx.notification.findFirstOrThrow({ where: { schoolId: a.schoolId, type: "BOOKED" } }))).toMatchObject({ title: expect.stringContaining("at 9:00 am") });
  const jobs = await api.app.get(Jobs).boss.findJobs<any>("reminder", { data: { bookingId: body.id } });
  expect(jobs.map((j) => (Date.parse(start) - new Date(j.startAfter).getTime()) / 3_600_000).sort()).toEqual([2, 24]); // real hours
});

describe("deleting an account", () => {
  const remove = (password = "correct-horse-battery", token = student) => call("POST", "/me/deletion", { password }, token);
  it("removes the person, frees the lessons, and keeps the money records", async () => {
    await sell(); await book(at(4, "09:00")); await setting("approveBookings", true); await book(at(5, "09:00"));
    expect((await call("GET", "/me/deletion", undefined, student)).body).toEqual({ minutes: 480, lessons: 2 });
    expect((await remove()).status).toBe(200);
    expect((await call("GET", "/me", undefined, student)).status).toBe(401);
    expect((await api.login("a", "student1", "SCHOOL_APP")).status).toBe(401);
    const { user, everything } = await inA(async (tx) => {
      const s = await tx.student.findFirstOrThrow({ where: { schoolId: a.schoolId, id: a.student1 }, include: { user: true, addresses: true, bookings: true } });
      return { user: s.user, everything: JSON.stringify([s, await tx.auditLog.findMany(), await tx.notification.findMany({ where: { userId: s.userId } })]) };
    });
    expect(user).toMatchObject({ status: "ANONYMIZED", name: "Deleted student", phone: null });
    expect(everything).not.toMatch(/student1@|Morley|Test St/);
    expect(await left()).toBe(600); // both sessions came back, for the owner to settle
    expect((await account()).purchases).toHaveLength(1);
    expect(await inA((tx) => tx.booking.groupBy({ by: ["status"], where: { schoolId: a.schoolId }, _count: true, orderBy: { status: "asc" } }))).toMatchObject([{ status: "CANCELLED", _count: 1 }, { status: "RELEASED", _count: 1 }]);
    expect(await inA((tx) => tx.notification.findFirst({ where: { schoolId: a.schoolId, type: "ACCOUNT_DELETED" } }))).toMatchObject({ body: expect.stringContaining("600 minutes") });
  });
  it("needs the right password, and is not for instructors or owners", async () => {
    expect((await remove("wrong-password")).status).toBe(403);
    expect((await call("GET", "/me", undefined, student)).status).toBe(200);
    for (const token of [owner, await as("instructor1")]) expect((await remove(undefined, token)).status).toBe(403);
  });
  it("the same email can register again", async () => {
    await remove();
    const again = await api.call("POST", "/auth/register", { body: { school: { id: a.schoolId }, name: "New Person", email: "student1@a.example", phone: "0400000000", password: "another-good-password", branchId: a.perth, transmission: "MANUAL" } });
    expect(again.status).toBe(202);
    expect(await inA((tx) => tx.user.count({ where: { schoolId: a.schoolId, email: "student1@a.example" } }))).toBe(1);
  });
});

it("one student cannot book and cancel all day", async () => {
  const codes = await Promise.all(Array.from({ length: 34 }, () => call("POST", "/bookings", { studentId: a.student1, startsAt: at(4, "09:00"), pickupId: randomUUID() }, student)));
  expect(codes.filter((c) => c.status === 429)).toHaveLength(4);
});
