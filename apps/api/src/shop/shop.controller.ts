import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from "@nestjs/common";
import {
  Account, branchToday, Created, CreditAdjust, LateFeePayment, Ok, OrderBooking, OrderStatusChange, Product, ProductCreate, ProductInput,
  ProductList, Reason, SaleInput,
} from "@lms/shared";
import { Allow, Who, type Principal } from "../auth/access";
import { Bookings } from "../booking/bookings.service";
import { balance, lockStudent, PAID, pools, spend } from "../booking/credits";
import { Database, type Tx } from "../core/database";
import { AppError, notFound, parse } from "../core/errors";
import { writeAudit } from "../core/records";
import { actor, changed, idFrom, studentReach, toDate } from "../people/common";
import { Cards, settle } from "./cards";
import { featuresOff, requireFeature } from "../school/features";
import { loadSettings } from "../school/settings";

const ok = { ok: true } as const;

@Controller()
export class ShopController {
  constructor(@Inject(Database) private readonly db: Database, @Inject(Bookings) private readonly bookings: Bookings, @Inject(Cards) private readonly cards: Cards) {}

  /** Students see what their branch sells now. The owner sees everything. */
  @Allow("products.view") @Get("products")
  async products(@Who() who: Principal) {
    const { schoolId } = who;
    const items = await this.db.inSchool(schoolId, async (tx) => {
      const student = who.role === "STUDENT" ? await tx.student.findFirstOrThrow({ where: { schoolId, userId: who.userId } }) : null;
      return tx.product.findMany({
        where: student ? { schoolId, branchId: student.branchId, visible: true, ...((await featuresOff(tx, schoolId)).has("SERVICES") ? { type: "PACKAGE" as const } : {}), OR: [{ availableFrom: null }, { availableFrom: { lte: new Date() } }] } : { schoolId },
        orderBy: [{ type: "asc" }, { position: "asc" }, { id: "asc" }],
      });
    });
    return ProductList.parse({ items });
  }

  @Allow("settings.change") @Post("products")
  async addProduct(@Who() who: Principal, @Body() body: unknown) {
    const input = parse(ProductCreate, body), { schoolId } = who;
    return Created.parse(await this.db.inSchool(schoolId, async (tx) => {
      if (!(await tx.branch.findFirst({ where: { schoolId, id: input.branchId, status: "ACTIVE" } }))) throw new AppError(400, "BRANCH_NOT_FOUND", "Choose an open branch");
      if (input.type !== "PACKAGE") await requireFeature(tx, schoolId, "SERVICES");
      const product = await tx.product.create({ data: { ...input, schoolId } });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "product.added", recordType: "product", recordId: product.id, after: { ...input } });
      return product;
    }));
  }

  /** Purchases keep their own copy, so a new price never touches what was sold. */
  @Allow("settings.change") @Put("products/:id")
  async saveProduct(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const id = idFrom(param), input = parse(ProductInput, body), { schoolId } = who;
    return Product.parse(await this.db.inSchool(schoolId, async (tx) => {
      const old = await tx.product.findFirst({ where: { schoolId, id } });
      if (!old) throw notFound();
      if ((old.type === "PACKAGE") !== (input.minutes !== null)) throw new AppError(400, "INVALID_INPUT", "A package needs its lesson time. Other items have none.");
      await writeAudit(tx, {
        schoolId, actor: actor(who), action: "product.changed", recordType: "product", recordId: id,
        before: { priceCents: old.priceCents, minutes: old.minutes, visible: old.visible },
        after: { priceCents: input.priceCents, minutes: input.minutes, visible: input.visible, fields: changed(old, input) },
      });
      return tx.product.update({ where: { schoolId_id: { schoolId, id } }, data: input });
    }));
  }

  /** The owner received cash or a bank transfer. The sale, the payment and the credit are saved together, once. */
  @Allow("payments.record") @Post("payments/manual")
  async sell(@Who() who: Principal, @Body() body: unknown) {
    const input = parse(SaleInput, body), { schoolId } = who, { id, studentId } = input;
    await this.db.inSchool(schoolId, async (tx) => {
      const student = await this.student(tx, who, studentId);
      const before = await tx.purchase.findFirst({ where: { schoolId, id } });
      if (before) {
        if (before.studentId === studentId && before.productId === input.productId) return; // the same press again
        throw new AppError(409, "ALREADY_USED", "Open the page again and repeat the sale");
      }
      if (student.school.status !== "ACTIVE") throw new AppError(409, "SCHOOL_LIMITED", "Sales are not available right now");
      if (student.status === "LEFT") throw new AppError(409, "STUDENT_NOT_ACTIVE", "This student has left the school");
      const product = await tx.product.findFirst({ where: { schoolId, id: input.productId, branchId: student.branchId, visible: true } });
      if (!product || (product.availableFrom && product.availableFrom > new Date())) throw new AppError(400, "PRODUCT_NOT_FOUND", "Choose an item this branch sells");
      if (product.type !== "PACKAGE") await requireFeature(tx, schoolId, "SERVICES");
      if (product.priceCents !== input.priceCents) throw new AppError(409, "PRICE_CHANGED", "The price has changed. Please check it again.");
      const paidAt = this.paidOn(input.paidOn, student.branch.timeZone);
      const { type, name, priceCents, minutes, expiryDays } = product;
      const saved = await tx.purchase.createMany({
        data: {
          id, schoolId, studentId, branchId: student.branchId, productId: product.id, type, name, priceCents, minutes,
          expiresAt: expiryDays ? new Date(Date.now() + expiryDays * 86_400_000) : null, orderStatus: type === "PACKAGE" ? "COMPLETED" : "NEW",
        },
        skipDuplicates: true,
      });
      if (saved.count !== 1) throw new AppError(409, "ALREADY_USED", "Open the page again and repeat the sale");
      if (priceCents) {
        await settle(tx, await tx.payment.create({
          data: { schoolId, studentId, purchaseId: id, amountCents: priceCents, method: input.method, status: "SUCCEEDED", recordedById: who.userId, paidAt }, include: { purchase: true, lateFee: true },
        }), who.userId);
      } else if (minutes) { // a gift has no invoice
        await tx.creditEntry.create({
          data: { schoolId, studentId, branchId: student.branchId, purchaseId: id, minutes, reason: "PURCHASE", createdById: who.userId, onceKey: `purchase:${id}` },
        });
      }
      await writeAudit(tx, {
        schoolId, actor: actor(who), action: "payment.recorded", recordType: "purchase", recordId: id,
        after: { studentId, productId: product.id, priceCents, minutes, method: input.method, paidOn: input.paidOn },
      });
    });
    return Created.parse({ id });
  }

  @Allow("credits.adjust") @Post("credits/adjust") @HttpCode(200)
  async adjust(@Who() who: Principal, @Body() body: unknown) {
    const { id, studentId, minutes, reason } = parse(CreditAdjust, body), { schoolId } = who;
    await this.db.inSchool(schoolId, async (tx) => {
      const { branchId } = await this.student(tx, who, studentId);
      const onceKey = `adjust:${id}`;
      if (await tx.creditEntry.findFirst({ where: { schoolId, onceKey: { startsWith: onceKey } } })) return;
      const entry = { reason: "ADJUSTMENT", note: reason, createdById: who.userId } as const;
      if (minutes > 0) await tx.creditEntry.create({ data: { ...entry, schoolId, studentId, branchId, minutes, onceKey } });
      else await spend(tx, { schoolId, studentId, branchId }, -minutes, new Date(), { ...entry, onceKey });
      await writeAudit(tx, { schoolId, actor: actor(who), action: "credit.adjusted", recordType: "student", recordId: studentId, after: { minutes }, reason });
    });
    return Ok.parse(ok);
  }

  @Allow("credits.view") @Get("students/:id/account")
  async account(@Who() who: Principal, @Param("id") param: string) {
    const { schoolId } = who, id = idFrom(param);
    return Account.parse(await this.db.inSchool(schoolId, async (tx) => {
      const student = await tx.student.findFirst({ where: { AND: [studentReach(who), { id }] }, include: { branch: true } });
      if (!student) throw notFound();
      const { branchId } = student;
      const list = await pools(tx, { schoolId, studentId: id, branchId }, new Date());
      const purchases = await tx.purchase.findMany({
        where: { schoolId, studentId: id, ...PAID }, orderBy: { id: "desc" }, take: 50, include: { product: true, bookings: { where: { status: { in: ["CONFIRMED", "COMPLETED"] } } } },
      });
      const entries = await tx.creditEntry.findMany({ where: { schoolId, studentId: id }, orderBy: { id: "desc" }, take: 50 });
      const fees = await tx.lateFee.findMany({
        where: { schoolId, booking: { studentId: id } }, orderBy: { id: "desc" }, take: 50, include: { payments: { where: { status: "SUCCEEDED" } } },
      });
      return {
        balanceMinutes: balance(list), lessonMinutes: (await loadSettings(tx, schoolId, branchId)).lessonMinutes, timeZone: student.branch.timeZone, cardPayments: await this.cards.isOn(tx, schoolId),
        packages: list.map((p) => ({ name: p.name, minutes: p.minutes, expiresAt: p.expiresAt?.toISOString() ?? null })),
        purchases: purchases.map((p) => ({
          id: p.id, name: p.name, type: p.type, priceCents: p.priceCents, minutes: p.minutes, needsInstructor: p.product.needsInstructor, boughtAt: p.createdAt.toISOString(),
          orderStatus: p.orderStatus, bookingId: p.bookings[0]?.id ?? null, testAt: p.bookings[0]?.startsAt.toISOString() ?? null,
        })),
        // Notes are the owner's own words, so only the owner reads them.
        entries: entries.map((e) => ({ id: e.id, at: e.createdAt.toISOString(), minutes: e.minutes, reason: e.reason, note: who.role === "OWNER" ? e.note : null })),
        lateFees: fees.map((f) => ({ id: f.id, bookingId: f.bookingId, amountCents: f.amountCents, state: f.payments.length ? "PAID" : f.waivedAt ? "WAIVED" : "OPEN" })),
      };
    }));
  }

  // --- Driving test orders ---

  @Allow("payments.record") @Post("orders/:id/booking")
  async bookOrder(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    return Created.parse({ id: await this.bookings.bookOrder(who, idFrom(param), parse(OrderBooking, body)) });
  }
  @Allow("payments.record") @Put("orders/:id/status")
  async orderStatus(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { status, reason } = parse(OrderStatusChange, body);
    await this.bookings.finishOrder(who, idFrom(param), status, reason);
    return Ok.parse(ok);
  }

  // --- Late fees ---

  @Allow("payments.record") @Post("late-fees/:id/pay") @HttpCode(200)
  async payFee(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const input = parse(LateFeePayment, body);
    return this.fee(who, param, async (tx, fee) => {
      await settle(tx, await tx.payment.create({
        include: { purchase: true, lateFee: true },
        data: {
          schoolId: who.schoolId, studentId: fee.booking.studentId, lateFeeId: fee.id, amountCents: fee.amountCents, method: input.method, status: "SUCCEEDED",
          recordedById: who.userId, paidAt: this.paidOn(input.paidOn, fee.booking.branch.timeZone),
        },
      }), who.userId);
      return { action: "late_fee.paid", reason: undefined };
    });
  }
  @Allow("policy.override") @Post("late-fees/:id/waive") @HttpCode(200)
  async waiveFee(@Who() who: Principal, @Param("id") param: string, @Body() body: unknown) {
    const { reason } = parse(Reason, body);
    return this.fee(who, param, async (tx, fee) => {
      await tx.lateFee.updateMany({ where: { schoolId: who.schoolId, id: fee.id }, data: { waivedAt: new Date(), waivedReason: reason, waivedById: who.userId } });
      return { action: "late_fee.waived", reason };
    });
  }

  private async fee(who: Principal, param: string, work: (tx: Tx, fee: { id: string; amountCents: number; booking: { studentId: string; branch: { timeZone: string } } }) => Promise<{ action: string; reason?: string }>) {
    const { schoolId } = who, id = idFrom(param);
    await this.db.inSchool(schoolId, async (tx) => {
      const found = await tx.lateFee.findFirst({ where: { schoolId, id }, include: { booking: { include: { branch: true } } } });
      if (!found) throw notFound();
      await lockStudent(tx, schoolId, found.booking.studentId);
      const open = await tx.lateFee.count({ where: { schoolId, id, waivedAt: null, payments: { none: { status: "SUCCEEDED" } } } });
      if (!open) throw new AppError(409, "FEE_CLOSED", "This fee was already paid or cancelled");
      const { action, reason } = await work(tx, found);
      await writeAudit(tx, { schoolId, actor: actor(who), action, recordType: "late_fee", recordId: id, after: { amountCents: found.amountCents }, reason });
    });
    return Ok.parse(ok);
  }

  private async student(tx: Tx, who: Principal, id: string) {
    await lockStudent(tx, who.schoolId, id);
    return tx.student.findFirstOrThrow({ where: { schoolId: who.schoolId, id }, include: { branch: true, school: { select: { status: true } } } });
  }
  private paidOn(date: string, timeZone: string): Date {
    if (date > branchToday(timeZone)) throw new AppError(400, "DATE_IN_FUTURE", "The payment date is in the future");
    return toDate(date);
  }
}
