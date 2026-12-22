import { randomUUID } from "node:crypto";
import { describe, expect, it, beforeEach, afterEach, vi, type MockInstance } from "vitest";
import { LessonMessages, sayWhen } from "../src/booking/messages";
import { Jobs, type NotificationJob } from "../src/jobs/jobs";
import { Mailer } from "../src/jobs/mailer";
import { Push } from "../src/jobs/push";
import { a, api, as, at, b, book, call, cancel, inA, intoPast, owner, sell, setting, soon, student, useLessons, x } from "./lessons";

useLessons();
const messages = (type?: string) => inA((tx) => tx.notification.findMany({ where: { schoolId: a.schoolId, type }, include: { user: { select: { role: true } } }, orderBy: { id: "asc" } }));
const planned = (queue: string, data: object) => api.app.get(Jobs).boss.findJobs<any>(queue, { data });
const remind = (bookingId: string, kind: "FIRST" | "LAST") => api.app.get(LessonMessages).remind({ schoolId: a.schoolId, bookingId, kind });
let TOKEN = ""; // a phone is known once in the whole system, so each test has its own
const phones = () => inA((tx) => tx.pushToken.findMany({ where: { schoolId: a.schoolId } }));

describe("the time in a message", () => {
  it("is the branch's clock, also after daylight saving ends", () => {
    expect(sayWhen(new Date("2026-12-30T00:00:00Z"), "Australia/Perth")).toBe("Wed 30 Dec at 8:00 am");
    expect(sayWhen(new Date("2027-04-03T01:30:00Z"), "Australia/Melbourne")).toBe("Sat 3 Apr at 12:30 pm"); // +11
    expect(sayWhen(new Date("2027-04-04T01:30:00Z"), "Australia/Melbourne")).toBe("Sun 4 Apr at 11:30 am"); // +10
  });
});

describe("booked, moved and cancelled", () => {
  beforeEach(() => sell());
  it("a booking tells both people once and plans two reminders", async () => {
    const start = at(4, "09:00"), { body } = await book(start);
    const sent = await messages("BOOKED");
    expect(sent.map((m) => m.user.role).sort()).toEqual(["INSTRUCTOR", "STUDENT"]);
    expect(sent[0]!.title).toMatch(/^Lesson booked: \w{3} \d+ \w+ at 9:00 am$/);
    expect(JSON.stringify(sent.map((m) => [m.title, m.body]))).not.toMatch(/Morley|Test St|student1|instructor1/i); // it shows on a locked screen
    const jobs = await planned("reminder", { bookingId: body.id });
    expect(jobs.map((j) => (Date.parse(start) - new Date(j.startAfter).getTime()) / 3_600_000).sort()).toEqual([2, 24]);
    expect(jobs.every((j) => new Date(j.keepUntil) > new Date(start))).toBe(true); // it is not cleaned up before its time
    for (const queue of ["notification", "push"]) expect(await planned(queue, { notificationId: sent[0]!.id })).toHaveLength(1);
  });
  it("a refused booking sends nothing", async () => {
    await book(at(4, "09:00"));
    const before = (await messages()).length;
    expect((await book(at(4, "09:00"))).status).toBe(409);
    expect(await messages()).toHaveLength(before);
  });
  it("a lesson soon gets only the reminder that is still ahead, and the school can turn one off", async () => {
    const { body } = await book(await soon());
    expect((await planned("reminder", { bookingId: body.id })).map((j) => j.data.kind)).toEqual(["LAST"]);
    await setting("lastReminderHours", 0);
    const later = (await book(at(4, "09:00"))).body.id;
    expect((await planned("reminder", { bookingId: later })).map((j) => j.data.kind)).toEqual(["FIRST"]);
  });
  it("a move sends one message, not a cancellation and a booking", async () => {
    const { body } = await book(at(4, "09:00"));
    const moved = await call("POST", `/bookings/${body.id}/move`, { expected: "FREE", startsAt: at(5, "14:00") }, student);
    expect(moved.status).toBe(201);
    const sent = await messages();
    expect(sent.map((m) => m.type)).toEqual(["BOOKED", "BOOKED", "MOVED", "MOVED"]);
    expect(sent[2]).toMatchObject({ title: expect.stringMatching(/moved to .* 2:00 pm/), body: expect.stringMatching(/It was on .* 9:00 am/) });
    await remind(body.id, "FIRST"); // planned for the old time
    expect(await messages("REMINDER_FIRST")).toHaveLength(0);
    await remind(moved.body.id, "FIRST");
    expect(await messages("REMINDER_FIRST")).toHaveLength(2);
  });
  it("a cancellation says what it cost, and only to the student", async () => {
    await cancel((await book(await soon())).body.id, "FREE_LATE");
    await cancel((await book(await soon())).body.id, "SESSION_USED");
    const sent = await messages("CANCELLED"), of = (role: string) => sent.filter((m) => m.user.role === role).map((m) => m.body);
    expect(of("STUDENT")).toEqual(["Cancelled by the student. Your session came back.", "Cancelled by the student. It was late, so the session is used."]);
    expect(of("INSTRUCTOR")).toEqual(["Cancelled by the student.", "Cancelled by the student."]);
  });
  it("a driving test order tells both when it is booked and when it is cancelled", async () => {
    const sold = await call("POST", "/payments/manual", { id: randomUUID(), studentId: a.student1, productId: x.test, priceCents: 30_000, method: "CASH", paidOn: at(0, "12:00").slice(0, 10) });
    const purchase = await inA((tx) => tx.purchase.findFirstOrThrow({ where: { schoolId: a.schoolId, type: "SERVICE" } }));
    expect(sold.status).toBe(201);
    expect((await call("POST", `/orders/${purchase.id}/booking`, { startsAt: at(6, "10:00"), minutes: 120, testCentre: "Joondalup", pickupId: x.home1 })).status).toBeLessThan(300);
    expect((await messages("BOOKED"))[0]!.title).toMatch(/^Driving test booked/);
    expect((await call("PUT", `/orders/${purchase.id}/status`, { status: "CANCELLED", reason: "Centre closed" })).status).toBeLessThan(300);
    expect((await messages("CANCELLED")).map((m) => m.body)).toEqual(["Cancelled by the school.", "Cancelled by the school."]);
  });
});

describe("reminders", () => {
  beforeEach(() => sell());
  it("arrive once, also when the job runs twice", async () => {
    const { body } = await book(at(4, "09:00"));
    await remind(body.id, "FIRST"); await remind(body.id, "FIRST");
    for (const m of await messages("REMINDER_FIRST")) {
      expect(await planned("push", { notificationId: m.id })).toHaveLength(1);
      expect(await planned("notification", { notificationId: m.id })).toHaveLength(m.user.role === "STUDENT" ? 1 : 0); // no email for instructors
    }
    expect((await messages("REMINDER_FIRST")).map((m) => m.title)).toEqual(Array(2).fill(expect.stringMatching(/^Reminder: lesson on .* 9:00 am$/)));
  });
  it("are not sent for a cancelled or past lesson, and a very late first one is left out", async () => {
    const gone = (await book(at(4, "09:00"))).body.id, past = (await book(at(5, "09:00"))).body.id, near = (await book(at(6, "09:00"))).body.id;
    await cancel(gone, "FREE"); await intoPast(past, 30); await intoPast(near, -60);
    for (const id of [gone, past, near]) await remind(id, "FIRST");
    expect(await messages("REMINDER_FIRST")).toHaveLength(0);
    await remind(near, "LAST");
    expect(await messages("REMINDER_LAST")).toHaveLength(2);
  });
});

describe("phones", () => {
  let request: MockInstance<Push["request"]>;
  const add = (token: string, phone = TOKEN) => call("POST", "/me/push-tokens", { token: phone }, token);
  const send = async () => {
    const mine = (await messages("BOOKED")).find((m) => m.user.role === "STUDENT")!;
    await api.app.get(Push).send({ schoolId: a.schoolId, notificationId: mine.id } satisfies NotificationJob);
  };
  beforeEach(async () => {
    TOKEN = `ExponentPushToken[${randomUUID()}]`;
    request = vi.spyOn(api.app.get(Push), "request").mockResolvedValue({ data: [{ status: "ok", id: "ticket-1" }] });
    await sell();
  });
  afterEach(() => request.mockRestore());

  it("get the title, the text and the lesson's id", async () => {
    expect((await add(student)).status).toBe(200);
    const { body } = await book(at(4, "09:00"));
    await send();
    expect(request).toHaveBeenCalledWith("send", [{ to: TOKEN, title: expect.stringContaining("Lesson booked"), body: expect.any(String), sound: "default", channelId: "lessons", data: { bookingId: body.id } }]);
    expect(await planned("receipts", { schoolId: a.schoolId })).toHaveLength(1);
  });
  it("stop when the person logs out, here or everywhere", async () => {
    await add(student); await book(at(4, "09:00"));
    await call("POST", "/auth/logout", { pushToken: TOKEN }, student);
    expect(await phones()).toHaveLength(0);
    const again = await as("student1");
    await add(again); await add(again, `ExponentPushToken[${randomUUID()}]`);
    await call("POST", "/auth/logout-all", {}, again);
    expect(await phones()).toHaveLength(0);
    const { userId } = (await messages("BOOKED")).find((m) => m.user.role === "STUDENT")!;
    await inA((tx) => tx.pushToken.create({ data: { schoolId: a.schoolId, token: TOKEN, userId } })); // left behind
    await send();
    expect(request).not.toHaveBeenCalled(); // no login is left
  });
  it("belong to the last person who logged in, and stay inside the school", async () => {
    await add(student); await add(await as("instructor1"));
    expect(await phones()).toHaveLength(1);
    const other = (await api.login("b", "student1", "SCHOOL_APP")).body.tokens.accessToken;
    expect((await add(other)).status).toBe(200); // says nothing about the other school's phone
    expect(await api.db.inSchool(b.schoolId, (tx) => tx.pushToken.count())).toBe(0);
    expect((await add(student, "not a token")).status).toBe(400);
    expect((await add(owner)).status).toBe(403);
  });
  it("that Apple or Google no longer knows are removed", async () => {
    await add(student); await book(at(4, "09:00"));
    request.mockResolvedValue({ data: [{ status: "error", details: { error: "DeviceNotRegistered" } }] });
    await send();
    expect(await phones()).toHaveLength(0);
    await add(student);
    const [phone] = await phones();
    request.mockResolvedValue({ data: { t1: { status: "error", details: { error: "DeviceNotRegistered" } } } });
    await api.app.get(Push).receipts({ schoolId: a.schoolId, tickets: [{ ticket: "t1", phoneId: phone!.id }] });
    expect(await phones()).toHaveLength(0);
  });
});

describe("the list of messages and the email copy", () => {
  it("shows only the person's own, and marks them read", async () => {
    await sell(); const { body } = await book(at(4, "09:00"));
    const list = async (token: string) => (await call("GET", "/me/notifications", undefined, token)).body.items;
    expect(await list(student)).toMatchObject([{ bookingId: body.id, read: false }]);
    expect(await list(await as("student2"))).toEqual([]);
    await call("POST", "/me/notifications/read", {}, student);
    expect((await list(student))[0].read).toBe(true);
    expect((await list(await as("instructor1")))[0].read).toBe(false);
  });
  it("goes by email once", async () => {
    await sell(); await book(at(4, "09:00"));
    const mailer = api.app.get(Mailer), mine = (await messages("BOOKED")).find((m) => m.user.role === "STUDENT")!;
    mailer.sent.length = 0;
    for (let i = 0; i < 2; i++) await mailer.notify({ schoolId: a.schoolId, notificationId: mine.id });
    expect(mailer.sent).toEqual([{ to: "student1@a.example", subject: mine.title, text: expect.stringContaining("School A") }]);
  });
});
