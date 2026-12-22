import { describe, expect, it, beforeEach } from "vitest";
import { a, account, as, at, book, call, cancel, inA, intoPast, left, owner, sale, sell, setting, soon, student, today, useLessons, x } from "./lessons";

useLessons();

describe("cancelling and moving", () => {
  beforeEach(() => sell());
  const lateLesson = async () => (await book(await soon())).body.id as string;
  const useFreeChange = async () => expect((await cancel(await lateLesson(), "FREE_LATE")).status).toBe(200);

  it("early is free; the first late change is forgiven; the second uses the session", async () => {
    await cancel((await book(at(4, "09:00"))).body.id, "FREE");
    expect(await left()).toBe(600);
    await useFreeChange();
    expect(await left()).toBe(600);
    const id = await lateLesson();
    expect((await call("GET", `/bookings/${id}/change-preview`, undefined, student)).body).toMatchObject({ kind: "SESSION_USED", returnCredit: false });
    expect((await cancel(id, "SESSION_USED")).status).toBe(200);
    expect(await left()).toBe(540);
    expect((await cancel(id, "SESSION_USED")).body.code).toBe("STATUS_NOT_POSSIBLE");
  });
  it("asks again when the result is not what the student was shown", async () => {
    const { body } = await cancel(await lateLesson(), "FREE");
    expect(body).toMatchObject({ code: "POLICY_RESULT_CHANGED", details: { kind: "FREE_LATE" } });
    expect(await left()).toBe(540);
  });
  it("another student taking the time gives the session back, once", async () => {
    await useFreeChange(); await sell(a.student2);
    const start = await soon(), { body } = await book(start);
    await cancel(body.id, "SESSION_USED");
    expect(await left()).toBe(540);
    await setting("upcomingPerStudent", 9);
    expect((await book(start, { id: a.student2, token: owner })).status).toBe(201);
    expect(await left()).toBe(600);
    expect(await inA((tx) => tx.booking.count({ where: { schoolId: a.schoolId, id: body.id, countsAsLate: false } }))).toBe(1);
  });
  it("the student who cancelled does not get it back by booking the time again", async () => {
    await useFreeChange();
    const start = await soon();
    await cancel((await book(start)).body.id, "SESSION_USED"); await book(start);
    expect(await left()).toBe(480);
  });
  it("a late fee keeps the session, uses the fee from the day of booking, and is dropped if the time is retaken", async () => {
    await useFreeChange(); await sell(a.student2);
    await setting("lateChoice", "CHARGE_FEE"); await setting("lateFeeCents", 2500);
    const start = await soon(), { body } = await book(start);
    await inA((tx) => tx.setting.updateMany({ where: { schoolId: a.schoolId, name: "lateFeeCents" }, data: { value: 9900 } }));
    expect((await cancel(body.id, "LATE_FEE")).status).toBe(200);
    expect(await account()).toMatchObject({ balanceMinutes: 600, lateFees: [{ amountCents: 2500, state: "OPEN" }] });
    await book(start, { id: a.student2, token: owner });
    expect((await account()).lateFees[0].state).toBe("WAIVED");
  });
  it("a paid late fee is not moved by itself: the owner is told once", async () => {
    await useFreeChange(); await sell(a.student2);
    await setting("lateChoice", "CHARGE_FEE"); await setting("lateFeeCents", 2500);
    const start = await soon(), { body } = await book(start);
    await cancel(body.id, "LATE_FEE");
    const [fee] = (await account()).lateFees, pay = () => call("POST", `/late-fees/${fee.id}/pay`, { method: "CASH", paidOn: today() });
    expect((await Promise.all([pay(), pay()])).map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await call("POST", `/late-fees/${fee.id}/waive`, { reason: "x" })).body.code).toBe("FEE_CLOSED");
    await book(start, { id: a.student2, token: owner });
    expect(await inA((tx) => tx.notification.count({ where: { schoolId: a.schoolId, type: "LATE_FEE_REFUND" } }))).toBe(1);
  });
  it("the school's own change and an excused one are free", async () => {
    await useFreeChange();
    const teacher = await as("instructor1");
    const one = await lateLesson();
    expect((await cancel(one, "FREE", teacher)).body.code).toBe("REASON_NEEDED");
    expect((await cancel(one, "FREE", teacher, { reason: "Car broke down" })).status).toBe(200);
    const two = await lateLesson();
    expect((await cancel(two, "FREE", student, { excuse: true, reason: "Sick" })).status).toBe(403);
    expect((await cancel(two, "FREE", student, { by: "SCHOOL" })).status).toBe(403);
    expect((await cancel(two, "FREE", owner, { by: "STUDENT", excuse: true, reason: "Sick" })).status).toBe(200);
    expect(await left()).toBe(600);
  });
  it("moves a lesson, and a taken time leaves the old lesson and the credit as they were", async () => {
    await sell(a.student2);
    const { body: mine } = await book(at(3, "09:00")); await book(at(3, "12:00"), { id: a.student2, token: owner });
    const move = (startsAt: string) => call("POST", `/bookings/${mine.id}/move`, { expected: "FREE", startsAt }, student);
    const refused = await move(at(3, "12:30"));
    expect(refused.body.code).toBe("SLOT_TAKEN");
    expect(refused.body.details.next.length).toBeGreaterThan(0);
    expect((await call("GET", `/bookings/${mine.id}`)).body.status).toBe("CONFIRMED");
    expect(await left()).toBe(540);
    const moved = await move(at(3, "09:30")); // overlaps its own old time, which is free again
    expect(moved.status).toBe(201);
    expect((await call("GET", `/bookings/${moved.body.id}`)).body).toMatchObject({ movedFromId: mine.id, pickupId: x.home1 });
    expect(await left()).toBe(540);
  });
  it("a late move follows the same policy", async () => {
    await useFreeChange();
    const id = await lateLesson();
    expect((await call("POST", `/bookings/${id}/move`, { expected: "SESSION_USED", startsAt: at(5, "09:00") }, student)).status).toBe(201);
    expect(await left()).toBe(480);
  });
});

describe("after the lesson", () => {
  beforeEach(() => sell());
  it("a no-show keeps the session used, and only after 15 minutes", async () => {
    const teacher = await as("instructor1"), { body: { id } } = await book(at(3, "09:00"));
    const noShow = (token = teacher) => call("POST", `/bookings/${id}/no-show`, {}, token);
    expect((await noShow()).body.code).toBe("TOO_EARLY");
    await intoPast(id, 14); expect((await noShow()).body.code).toBe("TOO_EARLY");
    expect((await cancel(id, "SESSION_USED")).body.code).toBe("ALREADY_STARTED");
    await intoPast(id, 16);
    expect((await noShow(student)).status).toBe(403);
    expect((await noShow()).status).toBe(200);
    expect(await left()).toBe(540);
  });
  it("time lost by a late instructor goes back, once", async () => {
    const { body: { id } } = await book(at(3, "09:00")), done = (lostMinutes: number) => call("POST", `/bookings/${id}/complete`, { lostMinutes });
    expect((await done(0)).body.code).toBe("NOT_STARTED");
    await intoPast(id, 70);
    expect((await done(90)).status).toBe(400);
    expect((await done(10)).status).toBe(200);
    expect((await done(10)).body.code).toBe("STATUS_NOT_POSSIBLE");
    expect(await left()).toBe(550);
  });
});

describe("driving test order", () => {
  it("reserves the instructor and car without credit, and cancelling frees them", async () => {
    await sell();
    const order = sale(a.student2, { productId: x.test, priceCents: 30_000 });
    await call("POST", "/payments/manual", order);
    const test = { startsAt: at(3, "09:00"), minutes: 120, testCentre: "Joondalup" };
    expect((await call("POST", `/orders/${order.id}/booking`, test)).status).toBe(201);
    expect((await call("POST", `/orders/${order.id}/booking`, test)).body.code).toBe("STATUS_NOT_POSSIBLE");
    expect((await book(at(3, "10:30"))).body.code).toBe("SLOT_TAKEN");
    expect((await account(a.student2)).purchases[0]).toMatchObject({ orderStatus: "BOOKED", testAt: test.startsAt });
    const status = (body: object) => call("PUT", `/orders/${order.id}/status`, body);
    expect((await status({ status: "COMPLETED" })).body.code).toBe("NOT_STARTED");
    expect((await status({ status: "CANCELLED" })).body.code).toBe("REASON_NEEDED");
    expect((await status({ status: "CANCELLED", reason: "Student is sick" })).status).toBe(200);
    expect((await book(at(3, "10:30"))).status).toBe(201);
  });
});
