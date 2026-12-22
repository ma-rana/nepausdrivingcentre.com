import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { beforeEach, describe, expect, it } from "vitest";
import { Jobs } from "../src/jobs/jobs";
import { Cards } from "../src/shop/cards";
import { env } from "./harness";
import { a, account, api, as, at, b, book, call, inA, left, owner, sale, sell, setting, student, today, useLessons, x } from "./lessons";

useLessons();
/** Stands in for Stripe. Only the signature check is the real one. */
const real = new Stripe("sk_test_never_used");
let made: { params: any; options: any }[], refunds: { params: any; options: any }[], intents: any[], refuse: Error | null, ready: string;
const ACCOUNT = () => `acct_${a.schoolId}`;
beforeEach(async () => {
  [made, refunds, intents, refuse, ready] = [[], [], [], null, "active"];
  const pages = new Map<string, any>();
  api.app.get(Cards).stripe = {
    webhooks: real.webhooks,
    checkout: { sessions: { create: async (params: any, options: any) => {
      made.push({ params, options });
      if (!pages.has(options.idempotencyKey)) pages.set(options.idempotencyKey, { url: `https://checkout.stripe.test/${pages.size + 1}` });
      return pages.get(options.idempotencyKey);
    } } },
    refunds: { create: async (params: any, options: any) => { if (refuse) throw refuse; refunds.push({ params, options }); return {}; } },
    paymentIntents: { list: () => intents },
    v2: { core: {
      accounts: { create: async () => ({ id: `acct_new_${a.schoolId}` }), retrieve: async () => ({ configuration: { merchant: { capabilities: { card_payments: { status: ready } } } } }) },
      accountLinks: { create: async (p: any) => ({ url: `https://connect.stripe.test/${p.account}` }) },
    } },
  } as unknown as Stripe;
});
async function cardsOn() {
  await api.db.platform.school.update({ where: { id: a.schoolId }, data: { stripeAccountId: ACCOUNT() }, select: { id: true } });
  await setting("cardPayments", true);
}
const send = async (event: object, secret = env.STRIPE_WEBHOOK_SECRET!) => {
  const payload = JSON.stringify(event), signature = real.webhooks.generateTestHeaderString({ payload, secret });
  return (await fetch(`${await api.app.getUrl()}/webhooks/stripe`, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": signature }, body: payload })).status;
};
let n = 0;
const paidEvent = (paymentId: string, more: object = {}, top: object = {}) => ({
  id: `evt_${a.schoolId}_${++n}`, object: "event", type: "checkout.session.completed", account: ACCOUNT(),
  data: { object: { object: "checkout.session", metadata: { paymentId }, payment_status: "paid", amount_total: 50_000, currency: "aud", payment_intent: `pi_${paymentId}`, ...more } }, ...top,
});
const buy = (id = randomUUID(), more = {}, token = student) => call("POST", "/checkout", { id, productId: x.pack, priceCents: 50_000, ...more }, token);
const lastPayment = () => made.at(-1)!.params.metadata.paymentId as string;
const payments = async (token = owner) => (await call("GET", `/students/${a.student1}/payments`, undefined, token)).body.items as any[];

describe("paying by card", () => {
  it("credit comes only from Stripe's signed message, and once", async () => {
    await cardsOn();
    const { status, body } = await buy();
    expect([status, body.url]).toEqual([200, "https://checkout.stripe.test/1"]);
    expect(made[0]).toMatchObject({ params: { line_items: [{ price_data: { currency: "aud", unit_amount: 50_000 } }] }, options: { stripeAccount: ACCOUNT() } });
    // Not paid yet: nothing is bought.
    expect(await left()).toBe(0);
    expect((await account()).purchases).toEqual([]);
    const id = lastPayment(), event = paidEvent(id);
    expect(await send(event, "whsec_somebody_else")).toBe(400);
    expect(await left()).toBe(0);
    expect(await Promise.all([send(event), send(event), send(paidEvent(id))])).toEqual([200, 200, 200]);
    expect(await send(event)).toBe(200);
    expect(await left()).toBe(600);
    expect(await payments(student)).toMatchObject([{ method: "CARD", amountCents: 50_000, invoice: { label: "INV-0001" } }]);
    expect(await inA((tx) => tx.invoice.count({ where: { schoolId: a.schoolId } }))).toBe(1);
    expect(await inA((tx) => tx.notification.count({ where: { schoolId: a.schoolId, type: "PAID" } }))).toBe(1);
  });
  it("a wrong amount, currency, school or an unpaid page adds nothing", async () => {
    await cardsOn(); await buy();
    const id = lastPayment();
    await api.db.platform.school.update({ where: { id: b.schoolId }, data: { stripeAccountId: `acct_${b.schoolId}` }, select: { id: true } });
    for (const event of [paidEvent(id, { amount_total: 100 }), paidEvent(id, { currency: "usd" }), paidEvent(id, { payment_status: "unpaid" }), paidEvent(id, {}, { account: `acct_${b.schoolId}` }), paidEvent(id, {}, { account: "acct_nobody" }), paidEvent(randomUUID())]) {
      expect(await send(event)).toBe(200);
    }
    expect(await left()).toBe(0);
    expect(await inA((tx) => tx.notification.count({ where: { schoolId: a.schoolId, type: "PAYMENT_PROBLEM" } }))).toBe(1);
  });
  it("pressing twice opens one page, and a changed price is refused", async () => {
    await cardsOn();
    const id = randomUUID(), urls = await Promise.all([buy(id), buy(id)]);
    expect(new Set(urls.map((u) => u.body.url)).size).toBe(1);
    expect((await buy(undefined, { priceCents: 100 })).body.code).toBe("PRICE_CHANGED");
    expect((await buy(id, {}, await as("student2"))).status).toBe(409); // somebody else's number
    for (const token of [owner, await as("instructor1")]) expect((await buy(undefined, {}, token)).status).toBe(403);
  });
  it("is off until the owner connects Stripe and switches it on", async () => {
    expect((await buy()).body.code).toBe("CARDS_OFF");
    expect((await account()).cardPayments).toBe(false);
    expect((await call("PUT", "/cards", { on: true })).body.code).toBe("CARDS_NOT_READY");
    expect((await call("POST", "/cards/connect", {})).body.url).toContain("acct_new_");
    ready = "pending";
    expect((await call("GET", "/business")).body).toMatchObject({ cards: "NOT_READY", cardsOn: false });
    expect((await call("PUT", "/cards", { on: true })).status).toBe(409);
    ready = "active";
    expect((await call("PUT", "/cards", { on: true })).status).toBe(200);
    expect((await account()).cardPayments).toBe(true);
    expect((await buy()).status).toBe(200);
  });
  it("a late fee can be paid by card, and paying a closed one warns the owner", async () => {
    await cardsOn(); await sell();
    const { id: bookingId } = (await book(at(4, "09:00"))).body;
    const fee = await inA((tx) => tx.lateFee.create({ data: { schoolId: a.schoolId, bookingId, amountCents: 2500 } }));
    expect((await call("POST", "/checkout", { lateFeeId: fee.id }, await as("student2"))).status).toBe(404);
    expect((await call("POST", "/checkout", { lateFeeId: fee.id }, student)).status).toBe(200);
    const id = lastPayment();
    await call("POST", `/late-fees/${fee.id}/pay`, { method: "CASH", paidOn: today() }); // meanwhile, at the office
    expect((await call("POST", "/checkout", { lateFeeId: fee.id }, student)).status).toBe(409);
    await send(paidEvent(id, { amount_total: 2500 }));
    expect(await inA((tx) => tx.notification.findFirst({ where: { schoolId: a.schoolId, type: "PAYMENT_PROBLEM" } }))).toMatchObject({ title: expect.stringContaining("already closed") });
    expect((await payments()).filter((p) => p.what === "Late fee").map((p) => p.method).sort()).toEqual(["CARD", "CASH"]);
  });
  it("the daily comparison reports a payment we never heard about, and adds nothing", async () => {
    await cardsOn(); await buy();
    intents = [{ status: "succeeded", metadata: { paymentId: lastPayment() } }, { status: "succeeded", metadata: {} }];
    await api.app.get(Cards).compare(); await api.app.get(Cards).compare();
    expect(await inA((tx) => tx.notification.count({ where: { schoolId: a.schoolId, type: "PAYMENT_PROBLEM" } }))).toBe(1);
    expect(await left()).toBe(0);
  });
});

describe("after the security check", () => {
  const problems = () => inA((tx) => tx.notification.findMany({ where: { schoolId: a.schoolId, type: "PAYMENT_PROBLEM" } }));
  it("money paid back or lost inside Stripe is reported once, and our own refunds are not", async () => {
    await cardsOn(); await buy(); const id = lastPayment(); await send(paidEvent(id));
    const event = (type: string, object: object) => ({ id: `evt_${a.schoolId}_${++n}`, object: "event", type, account: ACCOUNT(), data: { object: { payment_intent: `pi_${id}`, ...object } } });
    await send(event("refund.created", { id: "re_own", metadata: { refundId: randomUUID() } }));
    await send(event("charge.dispute.closed", { id: "dp_won", status: "won" }));
    await send(event("refund.created", { id: "re_other", metadata: {}, payment_intent: "pi_other_shop" }));
    expect(await problems()).toHaveLength(0);
    for (let i = 0; i < 2; i++) await send(event("refund.created", { id: "re_hand", metadata: {} }));
    await send(event("charge.dispute.closed", { id: "dp_lost", status: "lost" }));
    expect(await problems()).toHaveLength(2);
  });
  it("time bought during a move to another branch can be used there, and paying after leaving is reported", async () => {
    await cardsOn(); await buy(); const id = lastPayment();
    await inA((tx) => tx.student.updateMany({ where: { schoolId: a.schoolId, id: a.student1 }, data: { branchId: a.melbourne, instructorId: a.instructor2, status: "LEFT" } }));
    await send(paidEvent(id));
    expect(await left()).toBe(600);
    expect(await problems()).toHaveLength(1);
  });
  it("a booked lesson cannot be paid back and kept", async () => {
    await sell(); const { id } = (await payments())[0]; const { id: lesson } = (await book(at(4, "09:00"))).body;
    const all = (minutes: number) => call("POST", `/payments/${id}/refund`, { id: randomUUID(), amountCents: 50_000, minutes, reason: "x" });
    expect((await all(540)).body.code).toBe("CANCEL_FIRST");
    await call("POST", `/bookings/${lesson}/cancel`, { expected: "FREE", by: "SCHOOL", reason: "x" });
    expect((await all(600)).status).toBe(200);
  });
  it("after the last try the owner hears that a refund did not work", async () => {
    await cardsOn(); await buy(); const id = lastPayment(); await send(paidEvent(id));
    const refundId = randomUUID(); await call("POST", `/payments/${id}/refund`, { id: refundId, amountCents: 50_000, minutes: 600, reason: "x" });
    refuse = new Error("account disconnected");
    await api.app.get(Cards).sendRefund({ schoolId: a.schoolId, refundId }, true);
    expect((await payments())[0].refunds[0].state).toBe("FAILED");
  });
  it("a late bill changes nothing, and a paused school can still take its papers out", async () => {
    await cardsOn(); await sell();
    const status = (s: "PAYMENT_DUE" | "PAUSED") => api.db.platform.school.update({ where: { id: a.schoolId }, data: { status: s }, select: { id: true } });
    await status("PAYMENT_DUE");
    expect((await buy()).status).toBe(200);
    await status("PAUSED");
    expect((await buy()).status).toBe(403);
    expect((await call("POST", "/documents", { kind: "STATEMENT", id: a.student1 }, student)).status).toBe(200);
    expect((await call("POST", "/exports", { what: "STUDENTS", from: today(), to: today() })).status).toBe(200);
  });
});

describe("paying back", () => {
  const preview = async (id: string) => (await call("GET", `/payments/${id}/refund-preview`)).body;
  const refund = (id: string, amountCents: number, minutes: number, more = {}) => call("POST", `/payments/${id}/refund`, { id: randomUUID(), amountCents, minutes, reason: "Moving away", ...more });
  it("unused time at the price paid, the time taken away, a credit note, and Stripe asked once", async () => {
    await cardsOn(); await buy(); const paymentId = lastPayment(); await send(paidEvent(paymentId));
    await book(at(4, "09:00")); // one of ten lessons is used
    expect(await preview(paymentId)).toEqual({ maxCents: 50_000, suggestedCents: 45_000, minutes: 540 });
    expect((await refund(paymentId, 50_001, 540)).body.code).toBe("TOO_MUCH");
    expect((await refund(paymentId, 45_000, 600)).body.code).toBe("TIME_CHANGED");
    const id = randomUUID(), twice = await Promise.all([refund(paymentId, 45_000, 540, { id }), refund(paymentId, 45_000, 540, { id })]);
    expect(twice.map((r) => r.status)).toEqual([200, 200]);
    expect(await left()).toBe(0);
    expect((await payments())[0]).toMatchObject({ refundedCents: 45_000, creditNotes: [{ label: "INV-0002", totalCents: 45_000 }], refunds: [{ state: "SENDING" }] });
    const jobs = await api.app.get(Jobs).boss.findJobs<any>("refund", { data: { refundId: id } });
    expect(jobs).toHaveLength(1);
    await api.app.get(Cards).sendRefund(jobs[0]!.data); await api.app.get(Cards).sendRefund(jobs[0]!.data);
    expect(refunds).toMatchObject([{ params: { payment_intent: `pi_${paymentId}`, amount: 45_000 }, options: { stripeAccount: ACCOUNT() } }]);
    expect((await payments())[0].refunds[0].state).toBe("DONE");
    expect(await preview(paymentId)).toEqual({ maxCents: 5_000, suggestedCents: 0, minutes: 0 });
    expect((await call("POST", `/payments/${paymentId}/refund`, { id: randomUUID(), amountCents: 1, minutes: 0, reason: "x" }, student)).status).toBe(403);
  });
  it("tells the owner when Stripe says no, and tries again when it does not answer", async () => {
    await cardsOn(); await buy(); const paymentId = lastPayment(); await send(paidEvent(paymentId));
    const id = randomUUID(); await refund(paymentId, 50_000, 600, { id });
    const job = { schoolId: a.schoolId, refundId: id };
    refuse = new Error("timeout");
    await expect(api.app.get(Cards).sendRefund(job)).rejects.toThrow(); // the queue repeats it
    expect((await payments())[0].refunds[0].state).toBe("SENDING");
    refuse = new Stripe.errors.StripeInvalidRequestError({ type: "invalid_request_error", message: "no" } as any);
    await api.app.get(Cards).sendRefund(job);
    expect((await payments())[0].refunds[0].state).toBe("FAILED");
    expect(await inA((tx) => tx.notification.count({ where: { schoolId: a.schoolId, type: "REFUND_FAILED" } }))).toBe(1);
  });
  it("a paid test order is refunded, but only after its time is free", async () => {
    await sell(); await call("POST", "/payments/manual", sale(a.student1, { productId: x.test, priceCents: 30_000 }));
    const order = (await account()).purchases.find((p: any) => p.type === "SERVICE"), paid = (await payments()).find((p) => p.amountCents === 30_000);
    await call("POST", `/orders/${order.id}/booking`, { startsAt: at(5, "10:00"), minutes: 120, testCentre: "Joondalup" });
    expect((await refund(paid.id, 30_000, 0)).body.code).toBe("CANCEL_FIRST");
    await call("PUT", `/orders/${order.id}/status`, { status: "CANCELLED", reason: "x" });
    expect((await refund(paid.id, 30_000, 0)).status).toBe(200);
    expect((await account()).purchases.find((p: any) => p.id === order.id).orderStatus).toBe("REFUNDED");
    expect((await payments()).find((p) => p.id === paid.id).refunds[0].state).toBe("DONE"); // cash: the owner hands it over
  });
});

describe("invoices", () => {
  it("numbers have no gap and no double, even when many are paid at once and some fail", async () => {
    const buyers = [a.student1, a.student2];
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => call("POST", "/payments/manual", sale(buyers[i % 2], i % 4 === 3 ? { priceCents: 1 } : {}))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(9);
    const numbers = (await inA((tx) => tx.invoice.findMany({ where: { schoolId: a.schoolId }, orderBy: { number: "asc" } }))).map((i) => i.number);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it("GST counts from its date for new invoices, and an old invoice stays as it was", async () => {
    await sell();
    const business = { abn: "51 824 753 556", gstRegisteredFrom: today(), invoicePrefix: "NADC" };
    expect((await call("PUT", "/business", { ...business, abn: "51 824 753 557" })).status).toBe(400);
    expect((await call("PUT", "/business", business, student)).status).toBe(403);
    expect((await call("PUT", "/business", business)).status).toBe(200);
    await sell();
    const all = await inA((tx) => tx.invoice.findMany({ where: { schoolId: a.schoolId }, orderBy: { number: "asc" } }));
    expect(all.map((i) => i.gstCents)).toEqual([0, 4545]);
    expect((await payments()).map((p) => p.invoice.label)).toEqual(["NADC-0002", "INV-0001"]);
    await expect(inA((tx) => tx.invoice.updateMany({ where: { schoolId: a.schoolId }, data: { totalCents: 1 } }))).rejects.toThrow(/append-only|permission denied/);
  });
  it("documents are PDFs behind a link that is private, signed and short", async () => {
    await sell();
    const invoice = (await payments())[0].invoice.id, open = async (path: string) => fetch((await api.app.getUrl()) + path);
    for (const [kind, id] of [["INVOICE", invoice], ["RECEIPT", invoice], ["STATEMENT", a.student1]]) {
      const { status, body } = await call("POST", "/documents", { kind, id }, student);
      expect(status).toBe(200);
      const res = await open(body.path);
      expect([res.status, res.headers.get("content-type")]).toEqual([200, "application/pdf"]);
      expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
      expect((await call("POST", "/documents", { kind, id }, await as("student2"))).status).toBe(404);
      const [text, mark] = body.path.replace("/documents/", "").split("."), parts = JSON.parse(Buffer.from(text, "base64url").toString());
      const changed = Buffer.from(JSON.stringify([b.schoolId, ...parts.slice(1)])).toString("base64url");
      expect((await open(`/documents/${changed}.${mark}`)).status).toBe(404);
    }
    expect((await call("POST", "/documents", { kind: "INVOICE", id: invoice }, await as("instructor1"))).status).toBe(403);
  });
});
