// The student's lessons, credit and purchases, as the office sees them.
import { randomUUID } from "node:crypto";
import { branchToday, formatAud, type Account, type BookingView, type Product } from "@lms/shared";
import type { z } from "zod";
import { Field, Select, showTime } from "./fields";
import { Form } from "./forms";
import { Badge, Empty, type Tone } from "./frame";
import { adjustCredit, bookTest, payFee, sell, setOrder, waiveFee } from "./office";

export const LESSON_STATUS: Record<string, string> = { HELD: "Waiting for your answer", CONFIRMED: "Booked", COMPLETED: "Done", CANCELLED: "Cancelled", NO_SHOW: "Did not come", RELEASED: "Not confirmed" };
const TONE: Record<string, Tone> = { HELD: "warn", CONFIRMED: "good", COMPLETED: "plain", CANCELLED: "bad", NO_SHOW: "bad", RELEASED: "bad" };
export const LessonBadge = ({ status }: { status: string }) => <Badge tone={TONE[status] ?? "plain"}>{LESSON_STATUS[status]}</Badge>;
const ORDER: Record<string, string> = { NEW: "Not booked yet", BOOKED: "Booked", COMPLETED: "Done", CANCELLED: "Cancelled", REFUNDED: "Refunded" };
const REASON: Record<string, string> = {
  PURCHASE: "Bought", BOOKING: "Lesson", BOOKING_RETURN: "Lesson given back", LOST_TIME: "Instructor was late", ADJUSTMENT: "Correction", TRANSFER: "Changed branch", REFUND: "Refund", EXPIRY: "Ended",
};
export const hours = (minutes: number) => `${minutes < 0 ? "−" : ""}${Math.floor(Math.abs(minutes) / 60)} h${Math.abs(minutes) % 60 ? ` ${Math.abs(minutes) % 60} min` : ""}`;

/** The result of a change in plain words. */
export function outcomeText(o: { kind: string; feeCents: number; returnCredit: boolean; countsAsLate: boolean }) {
  if (o.kind === "SESSION_USED") return "Late: the session is used.";
  if (o.kind === "LATE_FEE") return `Late: the session goes back and a late fee of ${formatAud(o.feeCents)} is added.`;
  if (o.kind === "FREE_LATE") return "Late, but free this one time. The session goes back.";
  return "Free. The session goes back.";
}

export const Lessons = ({ items }: { items: BookingView[] }) => items.length === 0 ? <Empty title="No lessons yet" /> : (
  <ul className="plain">{items.map((b) => (
    <li key={b.id} className="between"><span><a href={`/bookings/${b.id}`}>{showTime(b.startsAt, b.timeZone)}</a><br /><span className="soft">{b.type === "TEST" && "Driving test "}with {b.instructor.name}</span></span><LessonBadge status={b.status} /></li>
  ))}</ul>
);

const Paid = ({ timeZone }: { timeZone: string }) => (
  <>
    <Select label="Paid by" name="method"><option value="CASH">Cash</option><option value="BANK_TRANSFER">Bank transfer</option></Select>
    <Field label="Paid on" name="paidOn" type="date" value={branchToday(timeZone)} />
  </>
);
/** Made when the page is shown: pressing the button twice sends the same number. */
const OnceId = () => <input type="hidden" name="id" value={randomUUID()} readOnly />;

export function AccountCards({ studentId, account: a, products }: { studentId: string; account: z.output<typeof Account>; products: z.output<typeof Product>[] }) {
  return (
    <>
      <div className="cols">
        <section className="card"><h2>Credit</h2>
          <p className="big">{hours(a.balanceMinutes)}<small> left ({Math.floor(a.balanceMinutes / a.lessonMinutes)} lessons)</small></p>
          {a.packages.length > 0 && <ul className="plain">{a.packages.map((p, n) => (
            <li key={n}>{p.name}: {hours(p.minutes)}{p.expiresAt && `, until ${showTime(p.expiresAt, a.timeZone)}`}</li>
          ))}</ul>}
          <details><summary>Correct the credit</summary>
            <Form key={a.entries.length} action={adjustCredit.bind(null, studentId)} button="Save correction">
              <OnceId /><Field label="Minutes" name="minutes" type="number" hint="Such as 60, or -60 to take away" /><Field label="Reason" name="reason" max={300} />
            </Form>
          </details>
          {a.entries.length > 0 && <details><summary>History</summary><ul className="plain">{a.entries.map((e) => (
            <li key={e.id}>{showTime(e.at, a.timeZone)}: {REASON[e.reason]} {e.minutes > 0 && "+"}{hours(e.minutes)}{e.note && ` (${e.note})`}</li>
          ))}</ul></details>}
        </section>
        <section className="card"><h2>Record a payment</h2>
          {products.length === 0 ? <p>This branch sells nothing yet. <a href="/packages">Add a package</a></p> : (
            <Form action={sell.bind(null, studentId)} button="Paid: add it">
              <OnceId />
              <Select label="Item" name="product">{products.map((p) => <option key={p.id} value={`${p.id}:${p.priceCents}`}>{p.name}, {formatAud(p.priceCents)}</option>)}</Select>
              <Paid timeZone={a.timeZone} />
            </Form>
          )}
        </section>
      </div>
      {a.lateFees.some((f) => f.state === "OPEN") && <section className="card"><h2>Late fees to pay</h2>
        {a.lateFees.filter((f) => f.state === "OPEN").map((f) => (
          <details key={f.id}><summary>{formatAud(f.amountCents)}</summary>
            <p><a href={`/bookings/${f.bookingId}`}>See the lesson</a></p>
            <div className="cols">
              <Form action={payFee.bind(null, f.id)} button="Paid"><Paid timeZone={a.timeZone} /></Form>
              <Form action={waiveFee.bind(null, f.id)} button="Do not charge" quiet><Field label="Reason" name="reason" max={300} /></Form>
            </div>
          </details>
        ))}
      </section>}
      {a.purchases.length > 0 && <section className="card"><h2>Bought</h2>
        {a.purchases.map((p) => p.type === "PACKAGE" ? <p key={p.id}>{p.name}, {formatAud(p.priceCents)}, {showTime(p.boughtAt, a.timeZone)}</p> : (
          <details key={p.id}><summary>{p.name}, {formatAud(p.priceCents)}: {ORDER[p.orderStatus]}{p.testAt && ` for ${showTime(p.testAt, a.timeZone)}`}</summary>
            {p.bookingId && <p><a href={`/bookings/${p.bookingId}`}>See or move it</a></p>}
            {p.orderStatus === "NEW" && p.needsInstructor && <Form action={bookTest.bind(null, p.id, a.timeZone)} button="Reserve instructor and car">
              <div className="grid"><Field label="Date" name="date" type="date" /><Field label="Start (branch time)" name="time" type="time" /><Field label="Minutes" name="minutes" type="number" value={120} />
                <Field label="Test centre" name="testCentre" max={100} /><Field label="Reason to pass the booking limits" name="overrideReason" optional max={300} /></div>
            </Form>}
            {(p.orderStatus === "NEW" || p.orderStatus === "BOOKED") && <div className="cols">
              <Form action={setOrder.bind(null, p.id, "COMPLETED")} button="Done" />
              <Form action={setOrder.bind(null, p.id, "CANCELLED")} button="Cancel this order" quiet><Field label="Reason" name="reason" max={300} hint="To pay money back, use the list of payments." /></Form>
            </div>}
          </details>
        ))}
      </section>}
    </>
  );
}
