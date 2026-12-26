import type { BookingView } from "@lms/shared";

/** Always the branch's clock, whatever the phone says. */
export const showTime = (iso: string, timeZone: string) => new Date(iso).toLocaleTimeString("en-AU", { timeZone, hour: "numeric", minute: "2-digit" });
/** A calendar date, so no time zone may move it. */
export const showDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-AU", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
export const showWhen = (b: Pick<BookingView, "date" | "startsAt" | "timeZone">) => `${showDate(b.date)}, ${showTime(b.startsAt, b.timeZone)}`;
export const hours = (minutes: number) => `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
export const TONE: Record<BookingView["status"], "good" | "warn" | "bad" | "plain"> = { HELD: "warn", CONFIRMED: "good", COMPLETED: "plain", CANCELLED: "bad", NO_SHOW: "bad", RELEASED: "bad" };
export const STATUS: Record<BookingView["status"], string> = { HELD: "Waiting for the school", CONFIRMED: "Booked", COMPLETED: "Done", CANCELLED: "Cancelled", NO_SHOW: "Did not come", RELEASED: "Not confirmed" };
