// Money is ALWAYS whole cents (integer). Decimals exist only when a person types or reads an amount.
import { z } from "zod";

export const Cents = z.number().int();
export const NonNegativeCents = Cents.nonnegative();

export function assertCents(value: number): void {
  if (!Number.isSafeInteger(value)) throw new Error(`Money must be whole cents, got ${value}`);
}

/** "1,234.5" -> 123450. Rejects anything that is not a plain amount with at most 2 decimals. */
export function parseAud(input: string): number {
  const text = input.trim().replace(/^A?\$/, "").replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error(`Invalid amount: "${input}"`);
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  assertCents(cents);
  return cents;
}

/** 123450 -> "A$1,234.50"; -1000 -> "−A$10.00" */
export function formatAud(cents: number): string {
  assertCents(cents);
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-AU");
  return `${cents < 0 ? "−" : ""}A$${dollars}.${String(abs % 100).padStart(2, "0")}`;
}

/** GST contained in a GST-INCLUSIVE amount (1/11th), rounded to the nearest cent. */
export function gstIncluded(totalCents: number): number {
  assertCents(totalCents);
  return Math.round(totalCents / 11);
}
