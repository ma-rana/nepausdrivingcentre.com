// Card payments, invoices, refunds and documents.
import { z } from "zod";
import { formatAud } from "./money";

/** The check number inside an Australian Business Number. */
export function isAbn(text: string): boolean {
  const d = text.replace(/\s/g, "");
  if (!/^\d{11}$/.test(d)) return false;
  return [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19].reduce((sum, w, n) => sum + w * (Number(d[n]) - (n === 0 ? 1 : 0)), 0) % 89 === 0;
}
export const invoiceLabel = (prefix: string, number: number) => `${prefix}-${String(number).padStart(4, "0")}`;

const abn = z.string().transform((t) => t.replace(/\s/g, "")).refine((t) => t === "" || isAbn(t), "This ABN is not correct");
export const BusinessInput = z.strictObject({ abn, gstRegisteredFrom: z.iso.date().nullable(), invoicePrefix: z.string().regex(/^[A-Z]{2,6}$/, "Use 2 to 6 capital letters") })
  .refine((b) => !b.gstRegisteredFrom || b.abn, { message: "A school registered for GST needs its ABN", path: ["abn"] });
export const CardState = z.enum(["UNAVAILABLE", "NOT_CONNECTED", "NOT_READY", "READY"]);
export const BusinessView = z.object({ abn: z.string(), gstRegisteredFrom: z.string().nullable(), invoicePrefix: z.string(), cards: CardState, cardsOn: z.boolean() });
export const CardsSwitch = z.strictObject({ on: z.boolean() });
export const LinkView = z.object({ url: z.url() });

/** The price is the one on the screen. The API reads the real one and refuses when they differ. */
export const CheckoutInput = z.union([
  z.strictObject({ id: z.uuid(), productId: z.uuid(), priceCents: z.number().int().positive() }), z.strictObject({ lateFeeId: z.uuid() }),
]);

export const PaymentList = z.object({ items: z.array(z.object({
  id: z.uuid(), what: z.string(), amountCents: z.number(), method: z.enum(["CARD", "CASH", "BANK_TRANSFER"]), paidOn: z.string(), refundedCents: z.number(),
  invoice: z.object({ id: z.uuid(), label: z.string() }).nullable(), creditNotes: z.array(z.object({ id: z.uuid(), label: z.string(), totalCents: z.number() })),
  refunds: z.array(z.object({ id: z.uuid(), amountCents: z.number(), state: z.enum(["DONE", "SENDING", "FAILED"]) })),
})) });

/** `suggestedCents`: unused time at the price that was paid. All unused time of the package is taken away with it. */
export const RefundPreview = z.object({ maxCents: z.number(), suggestedCents: z.number(), minutes: z.number() });
export const RefundInput = z.strictObject({ id: z.uuid(), amountCents: z.number().int().positive(), minutes: z.number().int().min(0), reason: z.string().trim().min(1).max(300) });

export const DocumentInput = z.strictObject({ kind: z.enum(["INVOICE", "RECEIPT", "STATEMENT"]), id: z.uuid() });
export const DocumentLink = z.object({ path: z.string().startsWith("/documents/") });
export const METHOD = { CARD: "Card", CASH: "Cash", BANK_TRANSFER: "Bank transfer" } as const;
/** "A$5.00" as PDF fonts can write it. */
export const plainAud = (cents: number) => formatAud(cents).replace("−", "-");
