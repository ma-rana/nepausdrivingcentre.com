import { BusinessView } from "@lms/shared";
import { get } from "../../../../lib/api";
import { Field } from "../../../../lib/fields";
import { Form } from "../../../../lib/forms";
import { connectCards, saveBusiness, switchCards } from "../../../../lib/office";

const STATE = {
  UNAVAILABLE: "Card payments are not set up on this server yet. Ask Topsolves.", NOT_CONNECTED: "Not connected yet. You need the school's ABN and bank account.",
  NOT_READY: "Stripe still needs something from you, or is checking your details.", READY: "Your Stripe account is ready.",
};
export default async function Page() {
  const b = await get(BusinessView, "/business");
  return (
    <>
      <h1>Payments</h1>
      <div className="cols">
        <section className="card"><h2>Card payments</h2>
          <p>Students pay in the app with Stripe. The money goes straight to your own Stripe account, and Stripe takes its fee there. Topsolves never holds it.</p>
          <p className={b.cards === "READY" ? "notice" : "notice warn"}>{STATE[b.cards]}</p>
          {(b.cards === "NOT_CONNECTED" || b.cards === "NOT_READY") && <Form action={connectCards} button={b.cards === "NOT_CONNECTED" ? "Connect Stripe" : "Continue with Stripe"} />}
          {b.cards === "READY" && !b.cardsOn && <Form key="on" action={switchCards.bind(null, true)} button="Let students pay by card" />}
          {b.cardsOn && b.cards !== "UNAVAILABLE" && <><p>Students can pay by card.</p><Form key="off" action={switchCards.bind(null, false)} button="Stop card payments" quiet /></>}
        </section>
        <section className="card"><h2>On your invoices</h2>
          <p className="soft">A change counts for new invoices only. Ask your accountant about GST.</p>
          <Form action={saveBusiness} button="Save">
            <Field label="ABN" name="abn" value={b.abn} max={14} optional />
            <Field label="Registered for GST from" name="gstRegisteredFrom" type="date" value={b.gstRegisteredFrom ?? ""} optional hint="Leave empty if the school is not registered" />
            <Field label="Letters before the invoice number" name="invoicePrefix" value={b.invoicePrefix} max={6} hint="2 to 6 capital letters" />
          </Form>
        </section>
      </div>
    </>
  );
}
