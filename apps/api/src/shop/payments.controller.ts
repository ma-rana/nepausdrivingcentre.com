import { createHmac, timingSafeEqual } from "node:crypto";
import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Put, Req, Res } from "@nestjs/common";
import { branchToday, BusinessInput, BusinessView, CardsSwitch, CheckoutInput, DocumentInput, DocumentLink, invoiceLabel, LinkView, Ok, ORDER_TRANSITIONS, PaymentList, RefundInput, RefundPreview, unusedRefundCents } from "@lms/shared";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request, Response } from "express";
import { Allow, EvenPaused, Public, Who, type Principal } from "../auth/access";
import { lockStudent } from "../booking/credits";
import { Database, ENV, type Tx } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import type { Env } from "../env";
import { Jobs } from "../jobs/jobs";
import { actor, day, idFrom, studentReach, toDate } from "../people/common";
import { Cards, CARDS_ON } from "./cards";
import { invoicePdf, issueInvoice, statementPdf, type Seller } from "./invoices";
import { requireFeature } from "../school/features";

const LINK_MS = 5 * 60_000;

@Controller()
export class PaymentsController {
  private readonly key: Buffer;
  constructor(@Inject(Database) private readonly db: Database, @Inject(Cards) private readonly cards: Cards, @Inject(Jobs) private readonly jobs: Jobs, @Inject(ENV) env: Env) {
    this.key = createHmac("sha256", env.ACCESS_TOKEN_SECRET).update("documents").digest();
  }

  // --- The school's business details ---

  @Allow("settings.change") @Get("business")
  async business(@Who() { schoolId }: Principal) {
    const s = await this.db.platform.school.findUniqueOrThrow({ where: { id: schoolId }, select: { abn: true, gstRegisteredFrom: true, invoicePrefix: true } });
    const on = await this.db.inSchool(schoolId, (tx) => tx.setting.findFirst({ where: { schoolId, scope: "SCHOOL", name: CARDS_ON } }));
    // Stripe being slow must not hide the rest of the page.
    const cards = await this.cards.state(schoolId).catch(() => "NOT_READY" as const);
    return BusinessView.parse({ abn: s.abn ?? "", gstRegisteredFrom: s.gstRegisteredFrom && day(s.gstRegisteredFrom), invoicePrefix: s.invoicePrefix, cards, cardsOn: on?.value === true });
  }
  /** Counts for new invoices only. Each issued one keeps its own copy. */
  @Allow("settings.change") @Put("business")
  async saveBusiness(@Who() who: Principal, @Body() body: unknown) {
    const { abn, gstRegisteredFrom, invoicePrefix } = parse(BusinessInput, body), { schoolId } = who;
    await this.db.platform.$transaction(async (tx) => {
      const was = await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { abn: true, gstRegisteredFrom: true, invoicePrefix: true } });
      await tx.school.update({ where: { id: schoolId }, data: { abn: abn || null, gstRegisteredFrom: gstRegisteredFrom ? toDate(gstRegisteredFrom) : null, invoicePrefix }, select: { id: true } });
      await writeAudit(tx, {
        schoolId, actor: actor(who), action: "business.changed", recordType: "school", recordId: schoolId,
        before: { abn: was.abn, gstRegisteredFrom: was.gstRegisteredFrom && day(was.gstRegisteredFrom), invoicePrefix: was.invoicePrefix }, after: { abn: abn || null, gstRegisteredFrom, invoicePrefix },
      });
    });
    return Ok.parse({ ok: true });
  }
  @Allow("settings.change") @Post("cards/connect") @HttpCode(200)
  async connect(@Who() who: Principal) {
    return LinkView.parse({ url: await this.cards.connect(who) });
  }
  @Allow("settings.change") @Put("cards")
  async switchCards(@Who() who: Principal, @Body() body: unknown) {
    const { on } = parse(CardsSwitch, body), { schoolId } = who;
    if (on && (await this.cards.state(schoolId)) !== "READY") throw new AppError(409, "CARDS_NOT_READY", "Finish the Stripe steps first");
    await this.db.inSchool(schoolId, async (tx) => {
      if (on) await requireFeature(tx, schoolId, "CARD_PAYMENTS");
      await tx.setting.upsert({ where: { schoolId_scope_name: { schoolId, scope: "SCHOOL", name: CARDS_ON } }, create: { schoolId, scope: "SCHOOL", name: CARDS_ON, value: on }, update: { value: on } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "cards.switched", recordType: "school", recordId: schoolId, after: { on } });
    });
    return Ok.parse({ ok: true });
  }

  // --- Paying by card ---

  @Allow("packages.buy") @Post("checkout") @HttpCode(200)
  async checkout(@Who() who: Principal, @Body() body: unknown) {
    return LinkView.parse({ url: await this.cards.checkout(who, parse(CheckoutInput, body)) });
  }
  /** Stripe calls this. The signature is the login. */
  @Public() @Post("webhooks/stripe") @HttpCode(200)
  async stripe(@Req() req: RawBodyRequest<Request>, @Headers("stripe-signature") signature?: string) {
    await this.cards.handle(this.cards.read(req.rawBody, signature));
    return { received: true };
  }

  // --- Payments, refunds and documents ---

  @Allow("credits.view") @Get("students/:id/payments")
  async payments(@Who() who: Principal, @Param("id") param: string) {
    const { schoolId } = who;
    return PaymentList.parse(await this.db.inSchool(schoolId, async (tx) => {
      const student = await tx.student.findFirst({ where: { AND: [studentReach(who), { id: idFrom(param) }] }, include: { branch: true } });
      if (!student) throw notFound();
      const rows = await tx.payment.findMany({
        where: { schoolId, studentId: student.id, status: "SUCCEEDED" }, orderBy: { id: "desc" }, take: 100,
        include: { purchase: true, refunds: { orderBy: { id: "asc" } }, invoice: { include: { invoicesByCreditFor: { orderBy: { number: "asc" } } } } },
      });
      const marks = await tx.webhookEvent.findMany({ where: { provider: { in: ["refund", "refund-failed"] }, eventId: { in: rows.flatMap((p) => p.refunds.map((r) => r.id)) } } });
      const stateOf = (id: string) => (marks.some((m) => m.eventId === id && m.provider === "refund-failed") ? "FAILED" : marks.some((m) => m.eventId === id) ? "DONE" : "SENDING");
      const label = (i: { seller: unknown; number: number }) => invoiceLabel((i.seller as Seller).prefix, i.number);
      return { items: rows.map((p) => ({
        id: p.id, what: p.purchase?.name ?? "Late fee", amountCents: p.amountCents, method: p.method, paidOn: p.method === "CARD" ? branchToday(student.branch.timeZone, p.paidAt!) : day(p.paidAt!),
        refundedCents: p.refunds.reduce((sum, r) => sum + r.amountCents, 0), refunds: p.refunds.map((r) => ({ ...r, state: p.method === "CARD" ? stateOf(r.id) : "DONE" })),
        invoice: p.invoice && { id: p.invoice.id, label: label(p.invoice) }, creditNotes: (p.invoice?.invoicesByCreditFor ?? []).map((c) => ({ ...c, label: label(c) })),
      })) };
    }));
  }

  @Allow("payments.record") @Get("payments/:id/refund-preview")
  async preview(@Who() { schoolId }: Principal, @Param("id") param: string) {
    return RefundPreview.parse(await this.db.inSchool(schoolId, async (tx) => (await this.refundable(tx, schoolId, idFrom(param))).view));
  }
  /** The money, the lesson time and the credit note are one step. A card is paid back by a job afterwards. */
  @Allow("payments.record") @Post("payments/:id/refund") @HttpCode(200)
  async refund(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const input = parse(RefundInput, body), { schoolId } = who, id = idFrom(param);
    await this.db.inSchool(schoolId, async (tx) => {
      const { studentId } = (await this.refundable(tx, schoolId, id)).payment;
      await lockStudent(tx, schoolId, studentId);
      if (await tx.refund.findFirst({ where: { schoolId, id: input.id, paymentId: id } })) return; // the same press again
      const { payment, pools, view } = await this.refundable(tx, schoolId, id); // read again: it may have changed while we waited
      if (input.amountCents > view.maxCents) throw new AppError(409, "TOO_MUCH", "That is more than what is left of this payment");
      if (input.minutes !== view.minutes) throw new AppError(409, "TIME_CHANGED", "The unused lesson time has changed. Please look again.");
      const { purchase } = payment;
      // Booked lessons are already taken out of the time that is left. Paying for them too would make them free.
      if (input.amountCents > view.suggestedCents && purchase?.minutes && (await tx.creditEntry.findFirst({ where: { schoolId, purchaseId: purchase.id, reason: "BOOKING", booking: { status: { in: ["HELD", "CONFIRMED"] } } } }))) {
        throw new AppError(409, "CANCEL_FIRST", "This student still has lessons booked with this package. Cancel them first, or pay back at most the suggested amount.");
      }
      if (purchase && purchase.type !== "PACKAGE") {
        if (purchase.orderStatus === "BOOKED") throw new AppError(409, "CANCEL_FIRST", "Cancel this order first, so that the instructor's time is free");
        if (input.amountCents === view.maxCents && ORDER_TRANSITIONS[purchase.orderStatus].includes("REFUNDED")) await tx.purchase.updateMany({ where: { schoolId, id: purchase.id }, data: { orderStatus: "REFUNDED" } });
      }
      const refund = await tx.refund.create({ data: { id: input.id, schoolId, paymentId: id, amountCents: input.amountCents, reason: input.reason, createdById: who.userId } });
      await tx.creditEntry.createMany({ data: pools.map((p) => ({
        schoolId, studentId, branchId: p.branchId, purchaseId: purchase!.id, minutes: -p.minutes, reason: "REFUND" as const, createdById: who.userId, onceKey: `refund:${refund.id}:${p.branchId}`,
      })) });
      if (payment.invoiceId) await issueInvoice(tx, { schoolId, studentId, type: "CREDIT_NOTE", creditForId: payment.invoiceId, lines: [{ text: `Refund: ${purchase?.name ?? "Late change fee"}`, quantity: 1, totalCents: input.amountCents }] });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "payment.refunded", recordType: "payment", recordId: id, after: { amountCents: input.amountCents, minutes: view.minutes }, reason: input.reason });
      if (payment.method === "CARD") await this.jobs.sendRefund(tx, { schoolId, refundId: refund.id });
    });
    return Ok.parse({ ok: true });
  }
  private async refundable(tx: Tx, schoolId: string, id: string) {
    const payment = await tx.payment.findFirst({ where: { schoolId, id, status: "SUCCEEDED" }, include: { purchase: true, refunds: true } });
    if (!payment) throw notFound();
    const maxCents = payment.amountCents - payment.refunds.reduce((sum, r) => sum + r.amountCents, 0), { purchase } = payment;
    if (!purchase?.minutes) return { payment, pools: [], view: { maxCents, suggestedCents: maxCents, minutes: 0 } };
    // The time may be in two branches after a move.
    const sums = await tx.creditEntry.groupBy({ by: ["branchId"], where: { schoolId, purchaseId: purchase.id }, _sum: { minutes: true } });
    const pools = sums.map((s) => ({ branchId: s.branchId, minutes: s._sum.minutes ?? 0 })).filter((s) => s.minutes > 0), minutes = pools.reduce((sum, p) => sum + p.minutes, 0);
    // Extra minutes, such as for a late instructor, are not worth money.
    const suggestedCents = Math.min(maxCents, unusedRefundCents(purchase.priceCents, purchase.minutes, purchase.minutes - Math.min(minutes, purchase.minutes)));
    return { payment, pools, view: { maxCents, suggestedCents, minutes } };
  }

  /** A link for one document, which works for 5 minutes. The phone opens it in its own PDF viewer. */
  @Allow("credits.view") @EvenPaused() @Post("documents") @HttpCode(200)
  async link(@Who() who: Principal, @Body() body: unknown) {
    const { kind, id } = parse(DocumentInput, body), { schoolId } = who;
    const found = await this.db.inSchool(schoolId, (tx) => (kind === "STATEMENT"
      ? tx.student.findFirst({ where: { AND: [studentReach(who), { id }] }, select: { id: true } }) : tx.invoice.findFirst({ where: { schoolId, id, student: studentReach(who) }, select: { id: true } })));
    if (!found) throw notFound();
    const text = Buffer.from(JSON.stringify([schoolId, kind, id, Date.now() + LINK_MS])).toString("base64url");
    return DocumentLink.parse({ path: `/documents/${text}.${this.sign(text)}` });
  }
  @Public() @Get("documents/:token")
  async document(@Param("token") token: string, @Res() res: Response) {
    const [text = "", mark = ""] = token.split("."), right = Buffer.from(this.sign(text)), given = Buffer.from(mark);
    if (right.length !== given.length || !timingSafeEqual(right, given)) throw notFound();
    const [schoolId, kind, id, until] = JSON.parse(Buffer.from(text, "base64url").toString()) as [string, string, string, number];
    if (until < Date.now()) throw new AppError(410, "LINK_ENDED", "This link has ended. Please open the document again.");
    const doc = await this.db.inSchool(schoolId, (tx) => (kind === "STATEMENT" ? statementPdf(tx, schoolId, id) : invoicePdf(tx, schoolId, id, kind === "RECEIPT")));
    if (!doc) throw notFound();
    res.setHeader("Content-Type", "application/pdf").setHeader("Content-Disposition", `inline; filename="${doc.name}"`).setHeader("X-Content-Type-Options", "nosniff").setHeader("Referrer-Policy", "no-referrer").send(await doc.pdf);
  }
  private sign = (text: string) => createHmac("sha256", this.key).update(text).digest("base64url");
}
