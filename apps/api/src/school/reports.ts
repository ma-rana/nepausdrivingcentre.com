import { Inject, Injectable } from "@nestjs/common";
import { branchToday, METHOD, toCsv, unusedRefundCents, type ExportKind } from "@lms/shared";
import type { z } from "zod";
import { Database, type Tx } from "../core/database";
import { day, toDate } from "../people/common";

export interface Span { from: string; to: string; branchId?: string }
const DAY = 86_400_000;

/** Every lesson and payment counts on the calendar of its own branch, so Perth and Melbourne both get their own midnight. */
@Injectable()
export class Reports {
  constructor(@Inject(Database) private readonly db: Database) {}

  private wide = ({ from, to }: Span) => ({ gte: new Date(toDate(from).getTime() - DAY), lt: new Date(toDate(to).getTime() + 2 * DAY) });
  async lessons(tx: Tx, schoolId: string, s: Span) {
    const rows = await tx.booking.findMany({
      where: { schoolId, branchId: s.branchId, startsAt: this.wide(s), status: { notIn: ["HELD", "RELEASED"] } }, orderBy: { startsAt: "asc" },
      include: { branch: true, student: { include: { user: { select: { name: true } } } }, instructor: { include: { user: { select: { name: true } } } } },
    });
    return rows.filter((b) => { const d = branchToday(b.branch.timeZone, b.startsAt); return d >= s.from && d <= s.to; });
  }
  /** Payments and refunds, each on the day the money moved. */
  async money(tx: Tx, schoolId: string, s: Span) {
    const include = { purchase: { include: { branch: true } }, lateFee: { include: { booking: { include: { branch: true } } } }, invoice: true, student: { include: { user: { select: { name: true } } } } } as const;
    const branch = s.branchId ? { OR: [{ purchase: { branchId: s.branchId } }, { lateFee: { booking: { branchId: s.branchId } } }] } : {};
    const payments = await tx.payment.findMany({ where: { schoolId, status: "SUCCEEDED", paidAt: this.wide(s), ...branch }, include, orderBy: { paidAt: "asc" } });
    const refunds = await tx.refund.findMany({ where: { schoolId, createdAt: this.wide(s), payment: { schoolId, ...branch } }, include: { payment: { include } }, orderBy: { createdAt: "asc" } });
    const zone = (p: (typeof payments)[number]) => (p.purchase?.branch ?? p.lateFee?.booking.branch)?.timeZone ?? "Australia/Perth", inside = (d: string) => d >= s.from && d <= s.to;
    return [
      ...payments.map((p) => ({ p, cents: p.amountCents, on: p.method === "CARD" ? branchToday(zone(p), p.paidAt!) : day(p.paidAt!) })), ...refunds.map((r) => ({ p: r.payment as (typeof payments)[number], cents: -r.amountCents, on: branchToday(zone(r.payment as (typeof payments)[number]), r.createdAt) })),
    ].filter((m) => inside(m.on)).map(({ p, cents, on }) => ({ on, cents, what: p.purchase?.name ?? "Late fee", branch: (p.purchase?.branch ?? p.lateFee?.booking.branch)?.name ?? "", student: p.student.user.name, method: p.method, invoice: p.invoice }));
  }
  private async unused(tx: Tx, schoolId: string, branchId?: string) {
    const sums = (await tx.creditEntry.groupBy({ by: ["studentId", "purchaseId"], where: { schoolId, branchId }, _sum: { minutes: true } })).filter((s) => (s._sum.minutes ?? 0) !== 0);
    const purchases = new Map((await tx.purchase.findMany({ where: { schoolId, id: { in: sums.flatMap((s) => s.purchaseId ?? []) } } })).map((p) => [p.id, p]));
    const names = new Map((await tx.student.findMany({ where: { schoolId, id: { in: sums.map((s) => s.studentId) } }, include: { user: { select: { name: true } } } })).map((s) => [s.id, s.user.name]));
    const all = new Map<string, { studentId: string; student: string; minutes: number; valueCents: number }>();
    for (const s of sums) {
      const row = all.get(s.studentId) ?? { studentId: s.studentId, student: names.get(s.studentId) ?? "", minutes: 0, valueCents: 0 }, minutes = s._sum.minutes ?? 0, bought = s.purchaseId ? purchases.get(s.purchaseId) : null;
      row.minutes += minutes;
      if (bought?.minutes && minutes > 0) row.valueCents += unusedRefundCents(bought.priceCents, bought.minutes, bought.minutes - Math.min(minutes, bought.minutes));
      all.set(s.studentId, row);
    }
    return [...all.values()].filter((r) => r.minutes > 0).sort((p, q) => q.minutes - p.minutes);
  }
  async report(tx: Tx, schoolId: string, s: Span) {
    const lessons = await this.lessons(tx, schoolId, s), money = await this.money(tx, schoolId, s);
    const people = new Map<string, { name: string; completed: number; minutes: number; noShows: number; cancelled: number }>();
    for (const b of lessons) {
      const row = people.get(b.instructorId) ?? { name: b.instructor.user.name, completed: 0, minutes: 0, noShows: 0, cancelled: 0 };
      if (b.status === "COMPLETED") { row.completed++; row.minutes += (b.endsAt.getTime() - b.startsAt.getTime()) / 60_000; }
      if (b.status === "NO_SHOW") row.noShows++;
      if (b.status === "CANCELLED") row.cancelled++;
      people.set(b.instructorId, row);
    }
    const items = new Map<string, { what: string; sold: number; cents: number }>();
    for (const m of money.filter((m) => m.cents > 0)) {
      const row = items.get(m.what) ?? { what: m.what, sold: 0, cents: 0 };
      row.sold++;
      row.cents += m.cents;
      items.set(m.what, row);
    }
    return {
      instructors: [...people.values()].sort((p, q) => q.completed - p.completed), revenue: [...items.values()].sort((p, q) => q.cents - p.cents),
      refundsCents: -money.filter((m) => m.cents < 0).reduce((sum, m) => sum + m.cents, 0), totalCents: money.reduce((sum, m) => sum + m.cents, 0), unused: await this.unused(tx, schoolId, s.branchId),
      noShows: lessons.filter((b) => b.status === "NO_SHOW").map((b) => ({ bookingId: b.id, startsAt: b.startsAt.toISOString(), timeZone: b.branch.timeZone, student: b.student.user.name, instructor: b.instructor.user.name })),
    };
  }
  async rows(tx: Tx, schoolId: string, what: z.output<typeof ExportKind>, s: Span): Promise<(string | number | null)[][]> {
    const dollars = (cents: number) => cents / 100, hours = (m: number) => Math.round((m / 60) * 100) / 100;
    if (what === "STUDENTS") {
      const list = await tx.student.findMany({ where: { schoolId, branchId: s.branchId, user: { status: { not: "ANONYMIZED" } } }, include: { user: true, branch: true, instructor: { include: { user: { select: { name: true } } } } }, orderBy: { id: "asc" } });
      return [["Name", "Email", "Phone", "Status", "Branch", "Instructor", "Gearbox", "Licence ends", "Registered"], ...list.map((p) => [p.user.name, p.user.email, p.user.phone, p.status, p.branch.name, p.instructor?.user.name ?? "", p.transmission, p.licenceExpiresOn ? day(p.licenceExpiresOn) : "", branchToday(p.branch.timeZone, p.createdAt)])];
    }
    if (what === "BOOKINGS") {
      const time = (d: Date, timeZone: string) => d.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
      return [["Date", "Start", "End", "Branch", "Student", "Instructor", "Status", "Type"], ...(await this.lessons(tx, schoolId, s)).map((b) => [branchToday(b.branch.timeZone, b.startsAt), time(b.startsAt, b.branch.timeZone), time(b.endsAt, b.branch.timeZone), b.branch.name, b.student.user.name, b.instructor.user.name, b.status, b.type])];
    }
    if (what === "PAYMENTS") return [["Date", "Student", "Item", "Branch", "Paid by", "Invoice number", "Amount (A$)"], ...(await this.money(tx, schoolId, s)).map((m) => [m.on, m.student, m.cents < 0 ? `Refund: ${m.what}` : m.what, m.branch, METHOD[m.method], m.invoice?.number ?? "", dollars(m.cents)])];
    const r = await this.report(tx, schoolId, s);
    if (what === "BY_INSTRUCTOR") return [["Instructor", "Lessons done", "Hours", "Did not come", "Cancelled"], ...r.instructors.map((i) => [i.name, i.completed, hours(i.minutes), i.noShows, i.cancelled])];
    if (what === "REVENUE") return [["Item", "Sold", "Amount (A$)"], ...r.revenue.map((i) => [i.what, i.sold, dollars(i.cents)]), ["Refunds", "", -dollars(r.refundsCents)], ["Total", "", dollars(r.totalCents)]];
    return [["Student", "Hours left", "Worth (A$)"], ...r.unused.map((u) => [u.student, hours(u.minutes), dollars(u.valueCents)])];
  }
  csv = (rows: (string | number | null)[][]) => toCsv(rows);
}
