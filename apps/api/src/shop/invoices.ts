// Issued invoices never change. Paid or not comes from the payments, and a refund gets its own credit note.
import PDFDocument from "pdfkit";
import { branchToday, gstIncluded, invoiceLabel, METHOD, plainAud } from "@lms/shared";
import type { Tx } from "../core/database";
import type { InvoiceType } from "../generated/prisma/client";
import { day } from "../people/common";

export interface Line { text: string; quantity: number; totalCents: number }
export interface Seller { name: string; abn: string | null; prefix: string; gst: boolean; address: string | null; phone: string | null; email: string | null; timeZone: string }

/** Call inside the transaction of the payment or refund, after the student is locked. */
export async function issueInvoice(tx: Tx, o: { schoolId: string; studentId: string; type: InvoiceType; lines: Line[]; creditForId?: string }) {
  const { schoolId, studentId } = o;
  const [school, student] = [await tx.school.findUniqueOrThrow({ where: { id: schoolId } }), await tx.student.findFirstOrThrow({ where: { schoolId, id: studentId }, include: { branch: true, user: true } })];
  const { branch } = student, original = o.creditForId ? (await tx.invoice.findFirstOrThrow({ where: { schoolId, id: o.creditForId } })).seller as unknown as Seller : null;
  // A credit note follows the GST of the invoice it corrects.
  const gst = original ? original.gst : !!school.gstRegisteredFrom && day(school.gstRegisteredFrom) <= branchToday(branch.timeZone);
  const seller: Seller = { name: school.name, abn: school.abn, prefix: school.invoicePrefix, gst, address: branch.address, phone: branch.phone, email: branch.email, timeZone: branch.timeZone };
  const totalCents = o.lines.reduce((sum, l) => sum + l.totalCents, 0);
  await tx.invoiceCounter.createMany({ data: { schoolId }, skipDuplicates: true });
  // The row stays locked until the transaction ends: a failed one gives its number back, so there is no gap.
  const { lastNumber } = await tx.invoiceCounter.update({ where: { schoolId }, data: { lastNumber: { increment: 1 } } });
  return tx.invoice.create({ data: {
    schoolId, studentId, type: o.type, number: lastNumber, creditForId: o.creditForId, seller: { ...seller }, buyer: { name: student.user.name }, lines: o.lines.map((l) => ({ ...l })), totalCents, gstCents: gst ? gstIncluded(totalCents) : 0,
  } });
}

/** The built-in PDF letters cover Western European languages. Anything else becomes "?" instead of breaking the page. */
const safe = (text: string) => text.normalize("NFC").replace(/[\u2212\u2010-\u2012]/g, "-").replace(/[^\n\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u20ac]/g, "?");
type Row = string[];

function page(title: string, seller: Seller, facts: [string, string][], draw: (table: (head: Row, rows: Row[], widths: number[]) => void, text: (t: string, bold?: boolean) => void) => void): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: title, Author: seller.name } }), parts: Buffer[] = [], width = doc.page.width - 100;
  const done = new Promise<Buffer>((ok, no) => { doc.on("data", (p: Buffer) => parts.push(p)); doc.on("end", () => ok(Buffer.concat(parts))); doc.on("error", no); });
  doc.font("Helvetica-Bold").fontSize(22).text(safe(title)).moveDown(0.5);
  doc.fontSize(12).text(safe(seller.name)).font("Helvetica").fontSize(10);
  for (const t of [seller.abn && `ABN ${seller.abn.replace(/^(\d\d)(\d{3})(\d{3})(\d{3})$/, "$1 $2 $3 $4")}`, seller.address, seller.phone, seller.email]) if (t) doc.text(safe(t));
  doc.moveDown();
  for (const [k, v] of facts) doc.font("Helvetica-Bold").text(safe(`${k}: `), { continued: true }).font("Helvetica").text(safe(v));
  doc.moveDown();
  const table = (head: Row, rows: Row[], widths: number[]) => {
    const line = (cells: Row, bold: boolean) => {
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(10);
      const height = Math.max(...cells.map((c, n) => doc.heightOfString(safe(c) || " ", { width: width * widths[n]! - 8 }))) + 8;
      if (doc.y + height > doc.page.height - 60) doc.addPage();
      const y = doc.y;
      let x = 50;
      cells.forEach((c, n) => { doc.text(safe(c), x, y + 4, { width: width * widths[n]! - 8, align: n === cells.length - 1 ? "right" : "left" }); x += width * widths[n]!; });
      doc.moveTo(50, y + height).lineTo(50 + width, y + height).lineWidth(0.5).strokeColor("#bbbbbb").stroke();
      doc.x = 50;
      doc.y = y + height;
    };
    line(head, true);
    for (const r of rows) line(r, false);
    doc.moveDown();
  };
  draw(table, (t, bold) => { doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 12 : 10).text(safe(t), 50); });
  doc.end();
  return done;
}
const showDay = (at: Date, timeZone: string) => at.toLocaleDateString("en-AU", { timeZone, day: "numeric", month: "long", year: "numeric" });

export async function invoicePdf(tx: Tx, schoolId: string, id: string, receipt: boolean): Promise<{ name: string; pdf: Promise<Buffer> } | null> {
  const inv = await tx.invoice.findFirst({ where: { schoolId, id }, include: { payments: { where: { status: "SUCCEEDED" } }, creditFor: true } });
  if (!inv || (receipt && !inv.payments.length)) return null;
  const seller = inv.seller as unknown as Seller, lines = inv.lines as unknown as Line[], label = invoiceLabel(seller.prefix, inv.number);
  const heading = receipt ? "Receipt" : inv.type === "CREDIT_NOTE" ? "Credit note" : seller.gst ? "Tax invoice" : "Invoice";
  const facts: [string, string][] = [[receipt ? "For invoice" : "Number", label], ["Date", showDay(receipt ? inv.payments[0]!.paidAt! : inv.createdAt, receipt && inv.payments[0]!.method !== "CARD" ? "UTC" : seller.timeZone)], ["To", (inv.buyer as { name: string }).name]];
  if (inv.creditFor) facts.push(["Corrects invoice", invoiceLabel((inv.creditFor.seller as unknown as Seller).prefix, inv.creditFor.number)]);
  return { name: `${heading.toLowerCase().replace(" ", "-")}-${label}.pdf`, pdf: page(heading, seller, facts, (table, text) => {
    table(["Item", "Quantity", seller.gst ? "Price with GST" : "Price"], lines.map((l) => [l.text, String(l.quantity), plainAud(l.totalCents)]), [0.6, 0.15, 0.25]);
    text(`Total: ${plainAud(inv.totalCents)}`, true);
    if (seller.gst) text(`The total includes GST of ${plainAud(inv.gstCents)}.`);
    if (inv.type === "INVOICE") {
      const paid = inv.payments.reduce((sum, p) => sum + p.amountCents, 0);
      for (const p of inv.payments) text(`Paid: ${plainAud(p.amountCents)}, ${METHOD[p.method].toLowerCase()}, ${showDay(p.paidAt!, p.method === "CARD" ? seller.timeZone : "UTC")}`);
      if (paid < inv.totalCents) text(`Still to pay: ${plainAud(inv.totalCents - paid)}`, true);
    }
  }) };
}

const WHY: Record<string, string> = { PURCHASE: "Bought", BOOKING: "Lesson", BOOKING_RETURN: "Lesson given back", LOST_TIME: "Instructor was late", ADJUSTMENT: "Correction", TRANSFER: "Changed branch", REFUND: "Refund", EXPIRY: "Ended" };
const hours = (m: number) => `${m < 0 ? "-" : ""}${Math.floor(Math.abs(m) / 60)} h${Math.abs(m) % 60 ? ` ${Math.abs(m) % 60} min` : ""}`;
/** What was paid, used and is left. */
export async function statementPdf(tx: Tx, schoolId: string, studentId: string): Promise<{ name: string; pdf: Promise<Buffer> } | null> {
  const student = await tx.student.findFirst({ where: { schoolId, id: studentId }, include: { user: true, branch: true, school: true } });
  if (!student) return null;
  const { branch, school } = student, zone = branch.timeZone, today = showDay(new Date(), zone);
  const payments = await tx.payment.findMany({ where: { schoolId, studentId, status: "SUCCEEDED" }, include: { purchase: true, refunds: true }, orderBy: { paidAt: "asc" } });
  const entries = await tx.creditEntry.findMany({ where: { schoolId, studentId }, orderBy: { id: "asc" } });
  let left = 0;
  const seller: Seller = { name: school.name, abn: school.abn, prefix: "", gst: false, address: branch.address, phone: branch.phone, email: branch.email, timeZone: zone };
  return { name: `statement-${branchToday(zone)}.pdf`, pdf: page("Account statement", seller, [["For", student.user.name], ["Date", today]], (table, text) => {
    text("Payments", true);
    table(["Date", "Item", "Paid by", "Amount"], payments.flatMap((p) => [
      [showDay(p.paidAt!, p.method === "CARD" ? zone : "UTC"), p.purchase?.name ?? "Late fee", METHOD[p.method], plainAud(p.amountCents)],
      ...p.refunds.map((r) => [showDay(r.createdAt, zone), `Refund: ${p.purchase?.name ?? "Late fee"}`, METHOD[p.method], plainAud(-r.amountCents)]),
    ]), [0.25, 0.4, 0.15, 0.2]);
    text("Lesson time", true);
    table(["Date", "What", "Time", "Left"], entries.map((e) => { left += e.minutes; return [showDay(e.createdAt, zone), WHY[e.reason] ?? e.reason, `${e.minutes > 0 ? "+" : ""}${hours(e.minutes)}`, hours(left)]; }), [0.3, 0.35, 0.175, 0.175]);
    text(`Lesson time left: ${hours(left)}`, true);
  }) };
}
