import { formatAud, ServiceView } from "@lms/shared";
import { get } from "../../../lib/api";
import { showDate } from "../../../lib/fields";
import { Badge, Head } from "../../../lib/frame";
import { Health, SCHOOL_STATUS, showMonth, Usage } from "../../../lib/service";

const NOTE = { ACTIVE: null, PAYMENT_DUE: "An invoice is not paid yet. Everything still works.", LIMITED: "New students, bookings and sales are stopped. Booked lessons go ahead.", PAUSED: "The school portal is read-only. You can still download your data.", CLOSED: null };

export default async function Page() {
  const v = await get(ServiceView, "/service"), [tone, label] = SCHOOL_STATUS[v.school.status], due = v.invoices.filter((i) => !i.paidAt), open = v.requests.filter((r) => r.state === "OPEN").length;
  return (
    <>
      <Head title="Overview"><a className="button" href={v.school.portalUrl}>Open the school portal</a></Head>
      {NOTE[v.school.status] && <p className="notice">{NOTE[v.school.status]}</p>}
      {v.help && <p className="notice warn">Emergency help is on. <a href="/help">See or stop it</a></p>}
      <section className="card hero">
        <div><p className="soft">Your plan</p><p className="big">{v.plan.name}</p><p className="soft">{formatAud(v.plan.monthlyCents)} a month{v.plan.endsOn && `, until ${showDate(v.plan.endsOn)}`}</p></div><Badge tone={tone}>{label}</Badge>
      </section>
      <Usage v={v} />
      <div className="cols">
        <section className="card"><h2>System</h2><Health h={v.health} /></section>
        <section className="card"><h2>To do</h2><ul className="plain">
          {due.map((i) => <li key={i.id}><a href="/invoices">Pay {formatAud(i.amountCents)} for {showMonth(i.month)}</a></li>)}
          {open > 0 && <li><a href="/services">{open === 1 ? "1 request is" : `${open} requests are`} with Topsolves</a></li>}
          {!due.length && !open && <li className="soft">Nothing to do.</li>}
        </ul></section>
      </div>
    </>
  );
}
