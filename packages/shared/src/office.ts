// The owner's dashboard, reports, exports, announcements and website information.
import { z } from "zod";
import { ProductType } from "./bookings";
import { PolicyType } from "./settings";

const DateOnly = z.iso.date(), Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time such as 09:00");
export const Dashboard = z.object({
  today: z.array(z.object({ id: z.uuid(), startsAt: z.string(), timeZone: z.string(), student: z.string(), instructor: z.string(), status: z.string() })),
  month: z.object({ newStudents: z.number(), revenueCents: z.number(), completed: z.number(), cancelled: z.number(), noShows: z.number() }),
  /** The last 8 weeks, oldest first. `from` is a Monday. */
  weeks: z.array(z.object({ from: z.string(), lessons: z.number() })),
});

const days = (q: { from: string; to: string }) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000;
const period = { from: DateOnly, to: DateOnly, branchId: z.uuid().optional() };
const fits = (q: { from: string; to: string }) => days(q) >= 0 && days(q) <= 366;
const FIT = { message: "Choose a period of at most one year", path: ["to"] };
export const ReportQuery = z.strictObject(period).refine(fits, FIT);
export const Report = z.object({
  instructors: z.array(z.object({ name: z.string(), completed: z.number(), minutes: z.number(), noShows: z.number(), cancelled: z.number() })),
  /** Money that came in, less money paid back in the same period. */
  revenue: z.array(z.object({ what: z.string(), sold: z.number(), cents: z.number() })), refundsCents: z.number(), totalCents: z.number(),
  /** Now, whatever the period: lessons that are paid and still owed. */
  unused: z.array(z.object({ studentId: z.uuid(), student: z.string(), minutes: z.number(), valueCents: z.number() })),
  noShows: z.array(z.object({ bookingId: z.uuid(), startsAt: z.string(), timeZone: z.string(), student: z.string(), instructor: z.string() })),
});
export const ExportKind = z.enum(["STUDENTS", "BOOKINGS", "PAYMENTS", "UNUSED_CREDIT", "BY_INSTRUCTOR", "REVENUE"]);
export const ExportQuery = z.strictObject({ what: ExportKind, ...period }).refine(fits, FIT);
export const ExportFile = z.object({ name: z.string(), csv: z.string() });

/** One CSV cell. A spreadsheet runs text that starts with = + - or @, so an apostrophe goes in front. */
function cell(value: string | number | null | undefined): string {
  if (typeof value === "number") return String(value);
  const text = /^[=+\-@\t\r]/.test(value ?? "") ? `'${value}` : (value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
export const toCsv = (rows: (string | number | null | undefined)[][]): string => `\ufeff${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;

/** `id` is made by the form, so pressing the button twice sends one message. */
export const AnnouncementInput = z.strictObject({ id: z.uuid(), branchId: z.uuid().nullable(), title: z.string().trim().min(3).max(80), body: z.string().trim().min(3).max(1000) });
export const AnnouncementList = z.object({ items: z.array(z.object({ id: z.string(), title: z.string(), body: z.string(), at: z.string(), people: z.number() })) });
export const Sent = z.object({ people: z.number() });
export const MuteView = z.object({ announcements: z.boolean() });
export const MuteInput = z.strictObject({ announcements: z.boolean() });

const OpenDay = z.strictObject({ weekday: z.number().int().min(1).max(7), open: Clock, close: Clock }).refine((d) => d.open < d.close, "The closing time must be after the opening time");
export const WebsiteBranch = z.strictObject({
  hours: z.array(OpenDay).max(7).refine((l) => new Set(l.map((d) => d.weekday)).size === l.length, "Each day once"), areas: z.array(z.string().trim().min(2).max(60)).max(100),
});
export const WebsiteTeam = z.strictObject({ instructorIds: z.array(z.uuid()).max(100) });
export const WebsiteView = z.object({
  portal: z.string(), ownDomain: z.string().nullable(),
  branches: z.array(z.object({ id: z.uuid(), name: z.string(), hours: z.array(OpenDay), areas: z.array(z.string()) })), team: z.array(z.object({ id: z.uuid(), name: z.string(), visible: z.boolean() })),
});
/** Everything the public website may show, and nothing else. A field that is not here cannot appear there. */
export const SiteInfo = z.object({
  name: z.string(),
  branches: z.array(z.object({
    name: z.string(), city: z.string(), state: z.string(), phone: z.string().nullable(), email: z.string().nullable(), address: z.string().nullable(), hours: z.array(OpenDay), areas: z.array(z.string()),
    products: z.array(z.object({ type: ProductType, name: z.string(), description: z.string().nullable(), priceCents: z.number(), minutes: z.number().nullable() })),
  })),
  team: z.array(z.object({ name: z.string(), branch: z.string(), bio: z.string().nullable(), languages: z.array(z.string()) })),
  policies: z.array(z.object({ type: PolicyType, branch: z.string().nullable(), body: z.string(), publishedAt: z.string() })),
});
