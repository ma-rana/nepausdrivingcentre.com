import { formatAud, METHOD, type PaymentList } from "@lms/shared";
import type { z } from "zod";
import { showDate } from "./fields";

const REFUND = { DONE: "paid back", SENDING: "being paid back", FAILED: "could not be paid back: look in your Stripe account" };
export const PaymentsCard = ({ studentId, items }: { studentId: string; items: z.output<typeof PaymentList>["items"] }) => (
  <section className="card"><div className="row"><h2>Payments</h2><a className="button quiet" href={`/documents/statement/${studentId}`}>Account statement (PDF)</a></div>
    {items.length === 0 ? <p>None yet.</p> : <ul className="plain">{items.map((p) => (
      <li key={p.id}><strong>{p.what}, {formatAud(p.amountCents)}</strong>, {METHOD[p.method].toLowerCase()}, {showDate(p.paidOn)}
        <div className="row">
          {p.invoice && <><a href={`/documents/invoice/${p.invoice.id}`}>Invoice {p.invoice.label}</a><a href={`/documents/receipt/${p.invoice.id}`}>Receipt</a></>}
          {p.creditNotes.map((c) => <a key={c.id} href={`/documents/invoice/${c.id}`}>Credit note {c.label}</a>)}
          {p.refundedCents < p.amountCents && <a href={`/payments/${p.id}/refund?student=${studentId}`}>Pay money back</a>}
        </div>
        {p.refunds.map((r) => <p key={r.id} className={r.state === "FAILED" ? "error" : undefined}>{formatAud(r.amountCents)} {REFUND[r.state]}</p>)}
      </li>
    ))}</ul>}
  </section>
);
