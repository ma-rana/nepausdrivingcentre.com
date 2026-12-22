import { describe, expect, it, beforeEach } from "vitest";
import { Holds } from "../src/booking/holds";
import { a, api, as, at, b, book, call, cancel, inA, left, owner, sell, setting, student, useLessons, x } from "./lessons";

useLessons();
const status = async (id: string) => (await call("GET", `/bookings/${id}`)).body.status;
const told = (type: string) => inA((tx) => tx.notification.findMany({ where: { schoolId: a.schoolId, type }, include: { user: { select: { role: true } } } }));
const publish = async (type = "TERMS", branchId: string | null = null) => (await call("POST", "/policies", { type, branchId, body: "These are the rules of the school." })).body.id as string;
const save = (values: object, branchId: string | null = null, token = owner) => call("PUT", "/settings", { branchId, values }, token);

describe("settings", () => {
  it("a branch value counts before the school's, and null goes back", async () => {
    expect((await save({ lessonMinutes: 90, freeHours: 48 })).status).toBe(200);
    await save({ lessonMinutes: 45 }, a.perth);
    const see = async (branchId?: string) => (await call("GET", `/settings${branchId ? `?branchId=${branchId}` : ""}`)).body;
    expect(await see(a.perth)).toMatchObject({ values: { lessonMinutes: 45, freeHours: 48, travelGapMinutes: 15 }, own: ["lessonMinutes"] });
    expect((await see(a.melbourne)).values.lessonMinutes).toBe(90);
    await save({ lessonMinutes: null }, a.perth);
    expect((await see(a.perth)).values.lessonMinutes).toBe(90);
  });
  it("count for the next booking, not for one that exists", async () => {
    await sell();
    const old = (await book(at(4, "09:00"))).body.id;
    await save({ freeHours: 200, freeLateChanges: 0 });
    const next = (await book(at(5, "09:00"))).body.id;
    const kind = async (id: string) => (await call("GET", `/bookings/${id}/change-preview`, undefined, student)).body.kind;
    expect([await kind(old), await kind(next)]).toEqual(["FREE", "SESSION_USED"]);
  });
  it("write who changed what, before and after", async () => {
    await save({ freeHours: 24, travelGapMinutes: 20 }); await save({ travelGapMinutes: 30 }); await save({ travelGapMinutes: 30 });
    const rows = (await call("GET", "/audit-log")).body.items.filter((r: any) => r.action === "settings.changed");
    expect(rows).toHaveLength(2); // saving the same value is not a change
    expect(rows[1].after).toEqual({ travelGapMinutes: 20 });
    expect(rows[0]).toMatchObject({ before: { travelGapMinutes: 20 }, after: { travelGapMinutes: 30 }, actor: expect.any(String) });
    expect(rows[0].actor).not.toBe("Unknown");
  });
  it("refuse wrong values, a fee without an amount, and everyone but the owner", async () => {
    for (const values of [{ lessonMinutes: 0 }, { lessonMinutes: 1.5 }, { lessonMinutes: "60" }, { nonsense: 1 }, { lateChoice: "CHARGE_FEE" }, { firstReminderHours: 2, lastReminderHours: 5 }]) {
      expect((await save(values)).status, JSON.stringify(values)).toBe(400);
    }
    expect((await call("GET", "/settings")).body).toMatchObject({ values: { lessonMinutes: 60, lateChoice: "USE_SESSION" }, own: [] });
    for (const who of ["student1", "instructor1"]) expect((await save({ lessonMinutes: 30 }, null, await as(who))).status).toBe(403);
    expect((await save({ lessonMinutes: 30 }, b.perth)).body.code).toBe("BRANCH_NOT_FOUND"); // another school's branch
  });
});

describe("policies", () => {
  const mine = async (token = student) => (await call("GET", "/me/policies", undefined, token)).body.items;
  const accept = (ids: string[], token = student) => call("POST", "/me/policy-acceptances", { ids }, token);
  beforeEach(() => sell());

  it("must be accepted before a student books, and again after a new version", async () => {
    const first = await publish();
    expect((await book(at(4, "09:00"))).body.code).toBe("POLICIES_NOT_ACCEPTED");
    expect((await accept([first])).status).toBe(200);
    expect((await accept([first])).status).toBe(200); // twice changes nothing
    expect((await book(at(4, "09:00"))).status).toBe(201);
    const second = await publish();
    expect(await mine()).toMatchObject([{ id: second, version: 2, accepted: false }]);
    expect((await accept([first])).body.code).toBe("POLICY_CHANGED");
    expect((await book(at(5, "09:00"))).body.code).toBe("POLICIES_NOT_ACCEPTED");
    expect((await book(at(5, "09:00"), { token: owner })).status).toBe(201); // the office may book by phone
    expect((await call("GET", "/policies")).body.items).toMatchObject([{ version: 2, current: true, accepted: 0 }, { version: 1, current: false, accepted: 1 }]);
  });
  it("a branch's own text replaces the school's there", async () => {
    await publish(); const perth = await publish("TERMS", a.perth); await publish("PRIVACY", a.melbourne);
    expect((await mine()).map((p: any) => p.id)).toEqual([perth]);
  });
  it("two published at once get two numbers", async () => {
    await Promise.all([publish(), publish(), publish()]);
    expect((await call("GET", "/policies")).body.items.map((p: any) => p.version)).toEqual([3, 2, 1]);
  });
  it("stay inside the school and with the owner", async () => {
    const id = await publish();
    const other = (await api.login("b", "student1", "SCHOOL_APP")).body.tokens.accessToken;
    expect(await mine(other)).toEqual([]);
    expect((await accept([id], other)).status).toBe(409);
    expect((await accept([id], await as("instructor1"))).status).toBe(403);
    expect((await call("POST", "/policies", { type: "TERMS", branchId: null, body: "These are my own rules." }, student)).status).toBe(403);
  });
});

describe("the school approves each booking", () => {
  beforeEach(async () => { await sell(); await sell(a.student2); await setting("approveBookings", true); });
  const end = async (id: string) => {
    await inA((tx) => tx.booking.updateMany({ where: { schoolId: a.schoolId, id }, data: { heldUntil: new Date(Date.now() - 1000) } }));
    await api.app.get(Holds).runFor(a.schoolId);
  };

  it("the time and the session are kept while the school decides", async () => {
    const { body } = await book(at(4, "09:00"));
    expect([await status(body.id), await left()]).toEqual(["HELD", 540]);
    expect((await book(at(4, "09:00"), { id: a.student2, token: owner })).body.code).toBe("SLOT_TAKEN");
    expect((await told("ASKED")).map((n) => n.user.role).sort()).toEqual(["OWNER", "STUDENT"]);
    expect(await told("BOOKED")).toHaveLength(0);
    expect((await call("GET", "/overview")).body.lessonsWaiting).toMatchObject([{ id: body.id }]);
    expect((await call("POST", `/bookings/${body.id}/approve`)).status).toBe(200);
    expect(await status(body.id)).toBe("CONFIRMED");
    expect(await told("BOOKED")).toHaveLength(2);
    expect((await call("POST", `/bookings/${body.id}/approve`)).status).toBe(409);
  });
  it("refused, withdrawn or forgotten: the session comes back once and the time is free", async () => {
    for (const how of ["refuse", "withdraw", "forget"]) {
      const { body } = await book(at(4, "09:00"));
      if (how === "refuse") {
        expect((await cancel(body.id, "FREE", owner, { by: "SCHOOL" })).body.code).toBe("REASON_NEEDED");
        expect((await cancel(body.id, "FREE", owner, { by: "SCHOOL", reason: "Car service" })).status).toBe(200);
      } else if (how === "withdraw") expect((await cancel(body.id, "FREE")).status).toBe(200);
      else { await end(body.id); await end(body.id); }
      expect([how, await status(body.id), await left()]).toEqual([how, "RELEASED", 600]);
    }
    expect(await told("RELEASED")).toHaveLength(2); // nobody is told what they did themselves
  });
  it("an answer after the end is refused, and approving and ending at once has one winner", async () => {
    const { body } = await book(at(4, "09:00"));
    await inA((tx) => tx.booking.updateMany({ where: { schoolId: a.schoolId, id: body.id }, data: { heldUntil: new Date(Date.now() - 1000) } }));
    const [answer] = await Promise.all([call("POST", `/bookings/${body.id}/approve`), api.app.get(Holds).runFor(a.schoolId)]);
    expect(answer.status).toBe(409);
    expect([await status(body.id), await left()]).toEqual(["RELEASED", 600]);
  });
  it("only the owner answers, a waiting lesson cannot be moved, and the office books directly", async () => {
    const { body } = await book(at(4, "09:00"));
    for (const who of ["student1", "instructor1"]) expect((await call("POST", `/bookings/${body.id}/approve`, {}, await as(who))).status).toBe(403);
    expect((await call("POST", `/bookings/${body.id}/move`, { expected: "FREE", startsAt: at(5, "09:00"), pickupId: x.home1 }, student)).status).toBe(409);
    expect([await status(body.id), await left()]).toEqual(["HELD", 540]); // the refused move changed nothing
    expect(await status((await book(at(6, "09:00"), { token: owner })).body.id)).toBe("CONFIRMED");
  });
});
