import { randomUUID } from "node:crypto";
import { formatAud, RefundPreview } from "@lms/shared";
import { get } from "../../../../../../lib/api";
import { Field } from "../../../../../../lib/fields";
import { Form } from "../../../../../../lib/forms";
import { hours } from "../../../../../../lib/lessons";
import { refundPayment } from "../../../../../../lib/office";

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ student?: string }> }) {
  const { id } = await params, { student = "" } = await searchParams, r = await get(RefundPreview, `/payments/${encodeURIComponent(id)}/refund-preview`);
  return (
    <>
      <h1>Pay money back</h1>
      <section className="card">
        {r.maxCents === 0 ? <p>All of this payment was already paid back.</p> : <>
          <p>{r.minutes > 0 ? `Unused lesson time: ${hours(r.minutes)}. It is worth ${formatAud(r.suggestedCents)} at the price that was paid. All of this time is taken away from the student.` : "This payment has no unused lesson time."}</p>
          <p>A card is paid back to the same card. You pay back cash or a bank transfer yourself.</p>
          <Form action={refundPayment.bind(null, id, student, r.minutes)} button="Pay back">
            <input type="hidden" name="id" value={randomUUID()} readOnly />
            <Field label="Amount (A$)" name="price" value={(r.suggestedCents / 100).toFixed(2)} hint={`At most ${formatAud(r.maxCents)}`} />
            <Field label="Reason" name="reason" max={300} />
          </Form>
        </>}
        {student && <p><a href={`/students/${encodeURIComponent(student)}`}>Back to the student</a></p>}
      </section>
    </>
  );
}
