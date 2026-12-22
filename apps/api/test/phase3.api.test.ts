import { randomUUID } from "node:crypto";
import { addDays } from "@lms/shared";
import { describe, expect, it } from "vitest";
import { isOverlap } from "../src/booking/bookings.service";
import { ownerLogin } from "./harness";
import { a, account, api, as, at, book, call, cancel, inA, left, owner, sale, sell, student, today, useLessons, x } from "./lessons";

useLessons();

describe("sales and credit", () => {
  it("adds the credit once, however often the button is pressed", async () => {
    const one = sale();
    const results = await Promise.all([1, 2, 3].map(() => call("POST", "/payments/manual", one)));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(await left()).toBe(600);
    expect(await inA((tx) => tx.payment.count({ where: { schoolId: a.schoolId } }))).toBe(1);
  });
  it("a new price never touches what was sold, and an old screen cannot sell at the old price", async () => {
    await sell();
    const product = { name: "10 lessons", description: "", priceCents: 60_000, minutes: 300, expiryDays: null, needsInstructor: false, visible: true };
    expect((await call("PUT", `/products/${x.pack}`, product)).status).toBe(200);
    expect((await account()).purchases[0]).toMatchObject({ priceCents: 50_000, minutes: 600 });
    expect((await call("POST", "/payments/manual", sale())).body.code).toBe("PRICE_CHANGED");
    await call("PUT", `/products/${x.pack}`, { ...product, visible: false });
    expect((await call("POST", "/payments/manual", sale(a.student1, { priceCents: 60_000 }))).body.code).toBe("PRODUCT_NOT_FOUND");
  });
  it("refuses a payment from the future and another branch's package", async () => {
    expect((await call("POST", "/payments/manual", sale(a.student1, { paidOn: addDays(today(), 2) }))).body.code).toBe("DATE_IN_FUTURE");
    expect((await call("POST", "/payments/manual", sale(a.student3))).body.code).toBe("PRODUCT_NOT_FOUND");
  });
  it("a correction needs a reason, counts once and never goes below zero", async () => {
    await sell();
    const fix = { id: randomUUID(), studentId: a.student1, minutes: -60, reason: "Counted twice" };
    expect((await call("POST", "/credits/adjust", { ...fix, reason: " " })).status).toBe(400);
    await call("POST", "/credits/adjust", fix); await call("POST", "/credits/adjust", fix);
    expect(await left()).toBe(540);
    expect((await call("POST", "/credits/adjust", { ...fix, id: randomUUID(), minutes: -600 })).body.code).toBe("NO_CREDIT");
  });
  it("uses the package that ends first, and splits one lesson over two", async () => {
    await sell();
    await inA(async (tx) => {
      await tx.product.updateMany({ where: { schoolId: a.schoolId, id: x.pack }, data: { minutes: 30, expiryDays: 60, name: "Short" } });
    });
    await sell();
    const { body } = await book(at(3, "09:00"));
    const lines = await inA((tx) => tx.creditEntry.findMany({ where: { schoolId: a.schoolId, bookingId: body.id }, include: { purchase: true }, orderBy: { id: "asc" } }));
    expect(lines.map((l) => [l.purchase!.name, l.minutes])).toEqual([["Short", -30], ["10 lessons", -30]]);
    await cancel(body.id, "FREE");
    expect((await account()).packages.map((p: any) => p.minutes)).toEqual([30, 600]);
  });
  it("moves with the student to another branch", async () => {
    await sell();
    const move = () => call("PUT", `/students/${a.student1}/placement`, { branchId: a.melbourne, instructorId: a.instructor2 });
    const { body } = await book(at(3, "09:00"));
    expect((await move()).body.code).toBe("HAS_BOOKINGS");
    await cancel(body.id, "FREE");
    expect((await move()).status).toBe(200);
    expect(await left()).toBe(600);
  });
});

describe("booking", () => {
  it("a student sees free times, books one and pays with one session", async () => {
    await sell();
    const start = at(3, "09:00"), day = addDays(today(), 3);
    const free = async () => (await call("GET", `/availability?studentId=${a.student1}&from=${day}&days=1&pickupId=${x.home1}`, undefined, student)).body.days[0].times;
    expect(await free()).toContain(start);
    expect((await book(start)).status).toBe(201);
    const after = await free();
    expect(after).not.toContain(at(3, "10:00")); // the 15-minute travel gap
    expect(after).toContain(at(3, "10:15"));
    expect(after).toContain(at(3, "07:45"));
    expect(after).not.toContain(at(3, "08:00"));
    expect(await left()).toBe(540);
    expect((await call("GET", `/bookings?from=${day}&days=1`, undefined, student)).body.items).toHaveLength(1);
  });
  it("20 people book the same time at once: one gets it, one session is used, the rest see other times", async () => {
    await sell(a.student1); await sell(a.student2);
    const start = at(4, "09:00");
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => book(start, { id: i % 2 ? a.student1 : a.student2, token: owner })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const refused = results.filter((r) => r.status !== 201);
    expect(new Set(refused.map((r) => r.body.code))).toEqual(new Set(["SLOT_TAKEN"]));
    expect(refused[0]!.body.details.next.length).toBe(5);
    expect(await left(a.student1) + await left(a.student2)).toBe(1140);
  });
  it("the last session cannot be spent twice at the same moment", async () => {
    await sell(); await call("POST", "/credits/adjust", { id: randomUUID(), studentId: a.student1, minutes: -540, reason: "Test" });
    const results = await Promise.all(["09:00", "11:00", "13:00"].map((t) => book(at(5, t))));
    expect(results.map((r) => r.body.code ?? "OK").sort()).toEqual(["NO_CREDIT", "NO_CREDIT", "OK"]);
    expect(await left()).toBe(0);
  });
  it("PostgreSQL itself refuses an overlap, and the API recognises that error", async () => {
    await sell(); const { body } = await book(at(3, "09:00"));
    const again = inA(async (tx) => {
      const { id, policy, ...row } = await tx.booking.findFirstOrThrow({ where: { schoolId: a.schoolId, id: body.id } });
      await tx.booking.create({ data: { ...row, policy: policy ?? {} } });
    });
    expect(isOverlap(await again.catch((e) => e))).toBe(true);
    expect(isOverlap(new Error("other"))).toBe(false);
  });
  it("needs credit, an approved student, an instructor and an open school", async () => {
    const start = at(3, "09:00");
    expect((await book(start)).body.code).toBe("NO_CREDIT");
    await sell();
    const change = (data: any) => inA((tx) => tx.student.updateMany({ where: { schoolId: a.schoolId, id: a.student1 }, data }));
    await change({ status: "ON_HOLD" }); expect((await book(start)).body.code).toBe("STUDENT_NOT_ACTIVE");
    await change({ status: "ACTIVE", instructorId: null }); expect((await book(start)).body.code).toBe("NO_INSTRUCTOR");
    await change({ instructorId: a.instructor1, licenceExpiresOn: new Date(addDays(today(), 1)) }); expect((await book(start)).body.code).toBe("STUDENT_LICENCE");
    await change({ licenceExpiresOn: new Date("2035-01-01") });
    await api.db.platform.school.update({ where: { id: a.schoolId }, data: { status: "LIMITED" }, select: { id: true } });
    expect((await book(start)).body.code).toBe("BOOKING_CLOSED");
  });
  it("students keep to the limits; the owner may pass them with a reason, never an overlap", async () => {
    await sell();
    const early = new Date(Math.ceil((Date.now() + 7_200_000) / 900_000) * 900_000).toISOString();
    await inA((tx) => tx.serviceArea.create({ data: { schoolId: a.schoolId, instructorId: a.instructor1, suburb: "Perth", postcode: "6000" } }));
    expect((await book(at(3, "09:00"))).body.code).toBe("OUTSIDE_AREA");
    expect((await book(at(3, "09:00"), { more: { overrideReason: "Please" } })).status).toBe(403);
    expect((await book(at(3, "09:00"), { token: owner })).body.code).toBe("OUTSIDE_AREA");
    expect((await book(at(3, "09:00"), { token: owner, more: { overrideReason: "Agreed by phone" } })).status).toBe(201);
    expect((await book(at(3, "09:30"), { token: owner, id: a.student1, more: { overrideReason: "Again" } })).body.code).toBe("SLOT_TAKEN");
    await inA((tx) => tx.serviceArea.deleteMany({ where: { schoolId: a.schoolId } }));
    expect(["TOO_SOON", "NOT_WORKING"]).toContain((await book(early)).body.code); // not working: across midnight
    const audit = await inA((tx) => tx.auditLog.findFirst({ where: { schoolId: a.schoolId, action: "booking.made" } }));
    expect(audit!.reason).toBe("Agreed by phone");
  });
  it("a fifth upcoming lesson is refused", async () => {
    await sell();
    for (const t of ["01:00", "03:00", "05:00", "07:00"]) expect((await book(at(3, t))).status).toBe(201);
    expect((await book(at(3, "09:00"))).body.code).toBe("TOO_MANY_BOOKINGS");
  });
  it("a changed working day keeps the booked lesson and offers nothing new", async () => {
    await sell(); const { body } = await book(at(3, "09:00")), day = addDays(today(), 3);
    await call("PUT", `/instructors/${a.instructor1}/days/${day}`, { ranges: [] });
    expect((await call("GET", `/bookings/${body.id}`)).body.status).toBe("CONFIRMED");
    const affected = async (token = owner) => call("GET", `/instructors/${a.instructor1}/affected-lessons`, undefined, token);
    expect((await affected()).body.items.map((l: any) => l.id)).toEqual([body.id]);
    expect((await affected(await as("instructor2"))).status).toBe(404);
    expect((await affected(student)).status).toBe(403);
    await call("PUT", `/instructors/${a.instructor1}/days/${day}`, { ranges: null });
    expect((await affected()).body.items).toEqual([]);
    await call("PUT", `/instructors/${a.instructor1}/days/${day}`, { ranges: [] });
    expect((await call("GET", `/availability?studentId=${a.student1}&from=${day}&days=1`)).body.days[0].times).toEqual([]);
  });
});

describe("who may do what", () => {
  it("only the owner sells, corrects credit, sets prices and waives fees", async () => {
    for (const token of [student, await as("instructor1")]) {
      const tries: [string, string][] = [["POST", "/payments/manual"], ["POST", "/credits/adjust"], ["POST", "/products"], ["PUT", `/products/${x.pack}`],
        ["POST", `/orders/${randomUUID()}/booking`], ["PUT", `/orders/${randomUUID()}/status`], ["POST", `/late-fees/${randomUUID()}/pay`], ["POST", `/late-fees/${randomUUID()}/waive`]];
      for (const [method, path] of tries) expect([path, (await call(method, path, {}, token)).status]).toEqual([path, 403]);
    }
    expect((await call("GET", "/products", undefined, await as("instructor1"))).status).toBe(403);
    expect((await call("GET", `/students/${a.student1}/account`, undefined, await as("instructor1"))).status).toBe(403);
  });
  it("another student, instructor or school finds nothing", async () => {
    await sell(); const { body: { id } } = await book(at(3, "09:00"));
    const ownerB = (await ownerLogin(api, "b")).accessToken;
    for (const token of [await as("student2"), await as("instructor2"), ownerB]) {
      const tries: [string, string, unknown?][] = [["GET", `/bookings/${id}`], ["GET", `/bookings/${id}/change-preview`], ["GET", `/availability?studentId=${a.student1}`],
        ["GET", `/students/${a.student1}/bookings`], ["POST", `/bookings/${id}/cancel`, { expected: "FREE", reason: "x" }],
        ["POST", `/bookings/${id}/move`, { expected: "FREE", reason: "x", startsAt: at(5, "09:00") }],
        ["POST", "/bookings", { studentId: a.student1, startsAt: at(5, "09:00"), pickupId: x.home1, reason: "x" }]];
      for (const [method, path, body] of tries) expect([path, (await call(method, path, body, token)).status]).toEqual([path, 404]);
      expect((await call("GET", `/bookings?from=${addDays(today(), 3)}`, undefined, token)).body.items).toEqual([]);
    }
    for (const [method, path, body] of [["GET", `/students/${a.student1}/account`], ["POST", "/payments/manual", sale()], ["POST", `/bookings/${id}/no-show`, {}], ["POST", `/bookings/${id}/complete`, {}],
      ["POST", "/credits/adjust", { id: randomUUID(), studentId: a.student1, minutes: 60, reason: "x" }]] as [string, string, unknown?][]) {
      expect([path, (await call(method, path, body, ownerB)).status]).toEqual([path, 404]);
    }
    expect((await book(at(5, "09:00"), { more: { pickupId: x.home2 } })).body.code).toBe("ADDRESS_NOT_FOUND");
    expect((await call("GET", `/students/${a.student1}/account`, undefined, await as("student2"))).status).toBe(404);
    expect((await call("GET", "/products", undefined, ownerB)).body.items).toEqual([]);
  });
  it("an instructor books for an assigned student with a reason, and sees only their own calendar", async () => {
    await sell(); const teacher = await as("instructor1");
    expect((await book(at(3, "09:00"), { token: teacher })).body.code).toBe("REASON_NEEDED");
    expect((await book(at(3, "09:00"), { token: teacher, more: { reason: "Asked in the car" } })).status).toBe(201);
    expect((await call("GET", "/bookings", undefined, teacher)).body).toMatchObject({ from: today(), today: today(), items: [{ status: "CONFIRMED" }] });
  });
});
