import { formatAud } from "@lms/shared";
import { Field } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import { Head } from "../../../../../lib/frame";
import { Invoices } from "../../../../../lib/service";
import { team } from "../../../../../lib/team-view";
import { draftInvoice, stepInvoice } from "../../../../../lib/team";

export default async function Page() {
  const { invoices, plan } = await team(), month = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" }).slice(0, 7);
  return (
    <>
      <Head title="Invoices" />
      <section className="card"><h2>Make an invoice</h2><p>{plan.name} plan: {formatAud(plan.monthlyCents)}. You see it as a draft first. A sent invoice cannot be changed.</p>
        <Form key={invoices.length} action={draftInvoice} button="Make draft"><div className="grid"><Field label="Month" name="month" type="month" value={month} /><Field label="Discount (A$)" name="discount" optional /><Field label="Reason for the discount" name="reason" optional max={100} /></div></Form></section>
      <Invoices items={invoices} steps={(i) => !i.sentAt ? <Form key="send" action={stepInvoice.bind(null, i.id, "SEND")} button="Send to the school" /> : !i.paidAt && <Form key="paid" action={stepInvoice.bind(null, i.id, "PAID")} button="It is paid" quiet />} />
    </>
  );
}
