// Card payments. The money goes straight to the school's own Stripe account; Topsolves never holds it.
// Stripe is never called inside a transaction, and only its signed webhook marks a card payment as paid.
import { Inject, Injectable, Logger } from "@nestjs/common";
import { CheckoutInput, formatAud } from "@lms/shared";
import Stripe from "stripe";
import type { z } from "zod";
import type { Principal } from "../auth/access";
import { lockStudent } from "../booking/credits";
import { Database, ENV, type Tx } from "../core/database";
import { AppError, notFound } from "../core/errors";
import { RateLimit } from "../core/rate-limit";
import { writeAudit } from "../core/records";
import type { Env } from "../env";
import type { Prisma } from "../generated/prisma/client";
import { Jobs, type RefundJob } from "../jobs/jobs";
import { tell, tellOwners } from "../people/tell";
import { featuresOff, requireFeature } from "../school/features";
import { Schools } from "../school/schools";
import { issueInvoice } from "./invoices";

const MINUTE = 60_000;
/** Stripe closes a payment page after this time. Its own minimum is 30 minutes. */
const PAGE_MINUTES = 32;
/** The row in `settings` that says students may pay by card. Not part of the settings form: it needs a ready account. */
export const CARDS_ON = "cardPayments";
const notNow = () => new AppError(409, "CARDS_OFF", "Card payment is not available right now. Please pay the school another way.");
type Payment = Prisma.PaymentGetPayload<{ include: { purchase: true; lateFee: true } }>;

/** Everything a successful payment causes: the credit, the invoice and the package's end date. The student must be locked. */
export async function settle(tx: Tx, payment: Payment, createdById: string | null): Promise<void> {
  const { schoolId, studentId, purchase } = payment;
  if (purchase?.minutes) {
    // The student may have changed branch while the payment page was open. Time can only be used where the student is.
    const { branchId } = await tx.student.findFirstOrThrow({ where: { schoolId, id: studentId } });
    await tx.creditEntry.createMany({ data: { schoolId, studentId, branchId, purchaseId: purchase.id, minutes: purchase.minutes, reason: "PURCHASE", createdById, onceKey: `purchase:${purchase.id}` }, skipDuplicates: true });
  }
  // The time of a package starts when it is paid.
  if (purchase?.expiresAt) await tx.purchase.updateMany({ where: { schoolId, id: purchase.id }, data: { expiresAt: new Date(Date.now() + purchase.expiresAt.getTime() - purchase.createdAt.getTime()) } });
  const invoice = await issueInvoice(tx, { schoolId, studentId, type: "INVOICE", lines: [{ text: purchase?.name ?? "Late change fee", quantity: 1, totalCents: payment.amountCents }] });
  await tx.payment.updateMany({ where: { schoolId, id: payment.id }, data: { invoiceId: invoice.id } });
}

@Injectable()
export class Cards {
  /** null when this server has no Stripe keys. */
  stripe: Stripe | null;
  private readonly log = new Logger("Cards");

  constructor(
    @Inject(ENV) private readonly env: Env, @Inject(Database) private readonly db: Database, @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(Schools) private readonly schools: Schools, @Inject(RateLimit) private readonly limits: RateLimit,
  ) {
    this.stripe = env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY, { timeout: 10_000, maxNetworkRetries: 2 }) : null;
  }
  private get api(): Stripe {
    if (!this.stripe) throw new AppError(409, "CARDS_UNAVAILABLE", "Card payments are not set up on this server yet");
    return this.stripe;
  }
  /** Stripe's own words can hold details, so only the kind of problem is written down. */
  private async ask<T>(work: (stripe: Stripe) => Promise<T>): Promise<T> {
    const { api } = this;
    try {
      return await work(api);
    } catch (e) {
      this.log.error(`Stripe refused: ${e instanceof Stripe.errors.StripeError ? `${e.type} ${e.code ?? ""}` : "no answer"}`);
      throw new AppError(502, "STRIPE_PROBLEM", "The payment service did not answer. Please try again.");
    }
  }

  // --- The school's own Stripe account ---

  async state(schoolId: string): Promise<"UNAVAILABLE" | "NOT_CONNECTED" | "NOT_READY" | "READY"> {
    if (!this.stripe) return "UNAVAILABLE";
    const { stripeAccountId } = await this.db.platform.school.findUniqueOrThrow({ where: { id: schoolId }, select: { stripeAccountId: true } });
    if (!stripeAccountId) return "NOT_CONNECTED";
    const account = await this.ask((s) => s.v2.core.accounts.retrieve(stripeAccountId, { include: ["configuration.merchant"] }));
    return account.configuration?.merchant?.capabilities?.card_payments?.status === "active" ? "READY" : "NOT_READY";
  }
  /** Stripe asks the owner for the business and bank details on its own pages. We never see them. */
  async connect(who: Principal): Promise<string> {
    const { schoolId } = who;
    await this.db.inSchool(schoolId, (tx) => requireFeature(tx, schoolId, "CARD_PAYMENTS"));
    const school = await this.db.platform.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, stripeAccountId: true, subdomain: true, ownDomain: true } });
    let account = school.stripeAccountId;
    if (!account) {
      const { email } = await this.db.inSchool(schoolId, (tx) => tx.user.findFirstOrThrow({ where: { schoolId, id: who.userId }, select: { email: true } }));
      // The school pays Stripe's fees and answers for disputes. That cannot be changed later.
      const made = await this.ask((s) => s.v2.core.accounts.create({
        contact_email: email, display_name: school.name, dashboard: "full", identity: { country: "au" }, defaults: { currency: "aud", responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      }, { idempotencyKey: `connect:${schoolId}` }));
      account = made.id;
      await this.db.platform.$transaction(async (tx) => {
        const { count } = await tx.school.updateMany({ where: { id: schoolId, stripeAccountId: null }, data: { stripeAccountId: made.id } });
        if (count) await writeAudit(tx, { schoolId, actor: { type: "USER", id: who.userId }, action: "cards.connected", recordType: "school", recordId: schoolId });
      });
    }
    const back = this.schools.portalUrl(school, "/payments"), id = account;
    return (await this.ask((s) => s.v2.core.accountLinks.create({ account: id, use_case: { type: "account_onboarding", account_onboarding: { refresh_url: back, return_url: back } } }))).url;
  }
  async isOn(tx: Tx, schoolId: string): Promise<boolean> {
    if (!this.stripe || (await featuresOff(tx, schoolId)).has("CARD_PAYMENTS")) return false;
    const [row, school] = [await tx.setting.findFirst({ where: { schoolId, scope: "SCHOOL", name: CARDS_ON } }), await tx.school.findUniqueOrThrow({ where: { id: schoolId } })];
    return row?.value === true && !!school.stripeAccountId && (school.status === "ACTIVE" || school.status === "PAYMENT_DUE");
  }

  // --- Paying ---

  async checkout(who: Principal, input: z.output<typeof CheckoutInput>): Promise<string> {
    const { schoolId, userId } = who;
    await this.limits.hit("checkout", schoolId, userId);
    const { payment, name, email, school } = await this.db.inSchool(schoolId, async (tx) => {
      if (!(await this.isOn(tx, schoolId))) throw notNow();
      const found = await tx.student.findFirstOrThrow({ where: { schoolId, userId } });
      await lockStudent(tx, schoolId, found.id);
      const student = await tx.student.findFirstOrThrow({ where: { schoolId, id: found.id }, include: { user: true, school: true } });
      const make = "productId" in input ? this.forProduct(tx, student, input) : this.forFee(tx, student, input.lateFeeId);
      return { ...(await make), email: student.user.email, school: student.school };
    });
    const back = this.schools.portalUrl(school, "/paid");
    // The same press gives the same values, and Stripe then answers with the same page.
    const session = await this.ask((s) => s.checkout.sessions.create({
      mode: "payment", allowed_payment_method_types: ["card"], customer_email: email, client_reference_id: payment.id, metadata: { paymentId: payment.id }, payment_intent_data: { metadata: { paymentId: payment.id } },
      line_items: [{ quantity: 1, price_data: { currency: "aud", unit_amount: payment.amountCents, product_data: { name } } }],
      expires_at: Math.floor(payment.createdAt.getTime() / 1000) + PAGE_MINUTES * 60, success_url: `${back}?done=1`, cancel_url: back,
    }, { stripeAccount: school.stripeAccountId!, idempotencyKey: `checkout:${payment.id}` }));
    if (!session.url) throw new AppError(409, "ALREADY_PAID", "This was already paid");
    return session.url;
  }
  private pageOpen = (p: { createdAt: Date; status: string }) => p.status === "PENDING" && Date.now() - p.createdAt.getTime() < MINUTE;

  private async forProduct(tx: Tx, student: { id: string; schoolId: string; branchId: string; status: string }, { id, productId, priceCents }: { id: string; productId: string; priceCents: number }) {
    const { schoolId, branchId } = student;
    const before = await tx.purchase.findFirst({ where: { schoolId, id }, include: { payments: true } });
    if (before) {
      const payment = before.payments[0];
      if (before.studentId === student.id && before.productId === productId && payment && this.pageOpen(payment)) return { payment, name: before.name }; // the same press again
      throw new AppError(409, "START_AGAIN", "Please choose the item again");
    }
    if (student.status === "LEFT") throw notNow();
    const product = await tx.product.findFirst({ where: { schoolId, id: productId, branchId, visible: true } });
    if (!product || (product.availableFrom && product.availableFrom > new Date())) throw new AppError(400, "PRODUCT_NOT_FOUND", "Choose an item this branch sells");
    if (product.type !== "PACKAGE") await requireFeature(tx, schoolId, "SERVICES");
    if (product.priceCents !== priceCents) throw new AppError(409, "PRICE_CHANGED", "The price has changed. Please check it again.");
    const { type, name, minutes, expiryDays } = product, now = new Date();
    await tx.purchase.create({ data: {
      id, schoolId, studentId: student.id, branchId, productId, type, name, priceCents, minutes, createdAt: now, expiresAt: expiryDays ? new Date(now.getTime() + expiryDays * 86_400_000) : null, orderStatus: type === "PACKAGE" ? "COMPLETED" : "NEW",
    } });
    return { payment: await tx.payment.create({ data: { schoolId, studentId: student.id, purchaseId: id, amountCents: priceCents, method: "CARD" } }), name };
  }
  private async forFee(tx: Tx, student: { id: string; schoolId: string }, id: string) {
    const { schoolId } = student, name = "Late change fee";
    const fee = await tx.lateFee.findFirst({ where: { schoolId, id, booking: { studentId: student.id } }, include: { payments: { orderBy: { id: "desc" } } } });
    if (!fee) throw notFound();
    if (fee.waivedAt || fee.payments.some((p) => p.status === "SUCCEEDED")) throw new AppError(409, "FEE_CLOSED", "This fee was already paid or cancelled");
    const open = fee.payments.find(this.pageOpen);
    return { payment: open ?? (await tx.payment.create({ data: { schoolId, studentId: student.id, lateFeeId: id, amountCents: fee.amountCents, method: "CARD" } })), name };
  }

  // --- What Stripe tells us ---

  /** The signature proves that it comes from Stripe. */
  read(body: Buffer | undefined, signature: string | undefined): Stripe.Event {
    if (!this.stripe || !this.env.STRIPE_WEBHOOK_SECRET || !body || !signature) throw new AppError(400, "BAD_SIGNATURE", "Not accepted");
    try {
      return this.stripe.webhooks.constructEvent(body, signature, this.env.STRIPE_WEBHOOK_SECRET);
    } catch {
      throw new AppError(400, "BAD_SIGNATURE", "Not accepted");
    }
  }
  async handle(event: Stripe.Event): Promise<void> {
    if (!event.account) return;
    const school = await this.db.platform.school.findUnique({ where: { stripeAccountId: event.account }, select: { id: true } });
    if (!school) return this.log.warn("An event for an account that no school uses");
    await this.db.inSchool(school.id, async (tx) => {
      // The event is noted in the same transaction. A repeat stops here, and a failure lets Stripe try again.
      const { count } = await tx.webhookEvent.createMany({ data: { provider: "stripe", eventId: event.id }, skipDuplicates: true });
      if (count) await this.work(tx, school.id, event);
    });
  }
  private async work(tx: Tx, schoolId: string, event: Stripe.Event): Promise<void> {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        if (event.data.object.payment_status === "paid") await this.paid(tx, schoolId, event.data.object);
        return;
      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        const id = event.data.object.metadata?.paymentId;
        if (id) await tx.payment.updateMany({ where: { schoolId, id, status: "PENDING" }, data: { status: "FAILED" } });
        return;
      }
      case "refund.failed": {
        const id = event.data.object.metadata?.refundId;
        if (id) await this.refundFailed(tx, schoolId, id);
        return;
      }
      case "refund.created": { // made by hand in Stripe: our own ones carry a refundId
        const { id, metadata, payment_intent } = event.data.object, intent = typeof payment_intent === "string" ? payment_intent : payment_intent?.id;
        if (!metadata?.refundId && intent && (await tx.payment.findFirst({ where: { schoolId, stripePaymentIntentId: intent } }))) await this.outside(tx, schoolId, id, "Money was paid back in Stripe");
        return;
      }
      case "charge.dispute.closed": {
        const { id, status, payment_intent } = event.data.object, intent = typeof payment_intent === "string" ? payment_intent : payment_intent?.id;
        if (status === "lost" && intent && (await tx.payment.findFirst({ where: { schoolId, stripePaymentIntentId: intent } }))) await this.outside(tx, schoolId, id, "A disputed payment was lost");
        return;
      }
      case "charge.dispute.created":
        await tellOwners(tx, this.jobs, schoolId, { type: "CARD_DISPUTE", onceKey: `dispute:${event.data.object.id}`, title: "A card payment is disputed", body: "Someone asked their bank for the money back. Answer in your Stripe account before the date shown there." });
    }
  }
  private outside = (tx: Tx, schoolId: string, id: string, title: string) => tellOwners(tx, this.jobs, schoolId, {
    type: "PAYMENT_PROBLEM", onceKey: `outside:${id}`, title, body: "The student still has the lesson time. Open the student and use “Correct the credit” to take it away. Do not use “Pay money back”: that would pay a second time.",
  });
  private async paid(tx: Tx, schoolId: string, session: Stripe.Checkout.Session): Promise<void> {
    const id = session.metadata?.paymentId, found = id ? await tx.payment.findFirst({ where: { schoolId, id } }) : null;
    if (!found) return; // the school sells other things with the same Stripe account
    await lockStudent(tx, schoolId, found.studentId);
    const payment = await tx.payment.findFirstOrThrow({ where: { schoolId, id: found.id }, include: { purchase: true, lateFee: { include: { payments: true } }, student: { include: { user: { select: { status: true } } } } } });
    if (payment.status === "SUCCEEDED") return;
    if (session.amount_total !== payment.amountCents || session.currency !== "aud") {
      await writeAudit(tx, { schoolId, actor: { type: "SYSTEM" }, action: "payment.mismatch", recordType: "payment", recordId: payment.id, before: { amountCents: payment.amountCents }, after: { amountCents: session.amount_total, currency: session.currency } });
      return tellOwners(tx, this.jobs, schoolId, { type: "PAYMENT_PROBLEM", onceKey: `mismatch:${payment.id}`, title: "A card payment does not match", body: "The amount is not the one we asked for, so no lesson time was added. Compare it with your Stripe account." });
    }
    const intent = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);
    await tx.payment.updateMany({ where: { schoolId, id: payment.id }, data: { status: "SUCCEEDED", paidAt: new Date(), stripePaymentIntentId: intent } });
    await settle(tx, payment, null);
    await writeAudit(tx, { schoolId, actor: { type: "SYSTEM" }, action: "payment.card", recordType: "payment", recordId: payment.id, after: { amountCents: payment.amountCents, purchaseId: payment.purchaseId, lateFeeId: payment.lateFeeId } });
    await tell(tx, this.jobs, schoolId, [payment.student.userId], { type: "PAID", onceKey: `paid:${payment.id}`, title: `Payment received: ${formatAud(payment.amountCents)}`, body: "Thank you. The invoice is in the app." });
    if (payment.student.status === "LEFT" || payment.student.user.status !== "ACTIVE") {
      await tellOwners(tx, this.jobs, schoolId, { type: "PAYMENT_PROBLEM", onceKey: `left:${payment.id}`, title: "Somebody paid after leaving the school", body: "The payment page was still open. Look in Reports > Payments, and pay the money back if it was a mistake." });
    }
    const twice = payment.lateFee && (payment.lateFee.waivedAt || payment.lateFee.payments.some((p) => p.id !== payment.id && p.status === "SUCCEEDED"));
    if (twice) await tellOwners(tx, this.jobs, schoolId, { type: "PAYMENT_PROBLEM", onceKey: `twice:${payment.id}`, title: "A late fee was paid that was already closed", body: "Open the student's payments and give the money back." });
  }

  // --- Paying back ---

  /** The refund is already saved, with the lesson time taken away. Asking twice pays back once. After the last try the owner hears about it. */
  async sendRefund({ schoolId, refundId }: RefundJob, last = false): Promise<void> {
    const refund = await this.db.inSchool(schoolId, (tx) => tx.refund.findFirstOrThrow({ where: { schoolId, id: refundId }, include: { payment: true, school: true } }));
    const { payment, school } = refund;
    if (payment.method !== "CARD" || !payment.stripePaymentIntentId || !school.stripeAccountId || (await this.db.withoutSchool.webhookEvent.findFirst({ where: { provider: { in: ["refund", "refund-failed"] }, eventId: refundId } }))) return;
    if (!this.stripe) throw new Error("No Stripe keys");
    try {
      await this.stripe.refunds.create({ payment_intent: payment.stripePaymentIntentId, amount: refund.amountCents, metadata: { refundId } }, { stripeAccount: school.stripeAccountId, idempotencyKey: `refund:${refundId}` });
    } catch (e) {
      // A plain "no" does not become a "yes" by asking again. Anything else is tried again by the queue.
      if (last || e instanceof Stripe.errors.StripeInvalidRequestError) return this.db.inSchool(schoolId, (tx) => this.refundFailed(tx, schoolId, refundId));
      throw new Error("Stripe did not take the refund");
    }
    await this.db.withoutSchool.webhookEvent.createMany({ data: { provider: "refund", eventId: refundId }, skipDuplicates: true });
  }
  private async refundFailed(tx: Tx, schoolId: string, id: string): Promise<void> {
    if (!(await tx.refund.findFirst({ where: { schoolId, id } }))) return;
    await tx.webhookEvent.createMany({ data: { provider: "refund-failed", eventId: id }, skipDuplicates: true });
    await tellOwners(tx, this.jobs, schoolId, { type: "REFUND_FAILED", onceKey: `refund:${id}`, title: "A refund did not work", body: "Stripe could not pay it back. Look at it in your Stripe account, or pay the student another way." });
  }

  /** Once a day: does Stripe agree with us? It reports, and never adds lesson time by itself. */
  async compare(now = new Date()): Promise<void> {
    if (!this.stripe) return;
    const schools = await this.db.platform.school.findMany({ where: { stripeAccountId: { not: null }, status: { not: "CLOSED" } }, select: { id: true, stripeAccountId: true } });
    for (const { id: schoolId, stripeAccountId } of schools) {
      try {
        const ids: string[] = [], until = Math.floor(now.getTime() / 1000);
        // The last hour is left out: its messages may still be on their way.
        for await (const p of this.stripe.paymentIntents.list({ created: { gte: until - 4 * 86_400, lte: until - 3600 }, limit: 100 }, { stripeAccount: stripeAccountId! })) {
          if (p.status === "succeeded" && p.metadata.paymentId) ids.push(p.metadata.paymentId);
        }
        await this.db.inSchool(schoolId, async (tx) => {
          const ours = new Set((await tx.payment.findMany({ where: { schoolId, id: { in: ids.filter((i) => /^[0-9a-f-]{36}$/.test(i)) }, status: "SUCCEEDED" }, select: { id: true } })).map((p) => p.id));
          for (const id of ids.filter((i) => !ours.has(i))) await tellOwners(tx, this.jobs, schoolId, { type: "PAYMENT_PROBLEM", onceKey: `missing:${id}`, title: "A card payment is missing here", body: "Stripe has a payment that this system did not get. Compare your Stripe account with the students' payments." });
        });
      } catch {
        this.log.error("Could not compare one school with Stripe"); // the other schools still get their turn
      }
    }
  }
}
