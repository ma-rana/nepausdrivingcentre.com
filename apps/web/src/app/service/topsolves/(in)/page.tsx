import { formatAud } from "@lms/shared";
import { showDate } from "../../../../lib/fields";
import { Badge, Head } from "../../../../lib/frame";
import { Health, SCHOOL_STATUS, showMonth, Usage } from "../../../../lib/service";
import { team } from "../../../../lib/team-view";

const LOW = 15;
export default async function Page() {
  const v = await team(), [tone, label] = SCHOOL_STATUS[v.school.status], open = v.requests.filter((r) => r.state === "OPEN").length, due = v.invoices.filter((i) => i.sentAt && !i.paidAt), off = v.features.filter((f) => !f.on).length;
  const failed = v.failedJobs.reduce((sum, j) => sum + j.count, 0);
  return (
    <>
      <Head title={v.school.name}><Badge tone={tone}>{label}</Badge></Head>
      {v.help && <p className="notice warn">Emergency help is on. <a href="/topsolves/help">Help someone or stop it</a></p>}
      <section className="card hero"><div><p className="soft">Plan</p><p className="big">{v.plan.name}</p><p className="soft">{formatAud(v.plan.monthlyCents)} a month{v.plan.endsOn && `, until ${showDate(v.plan.endsOn)}`}</p></div>
        <div><p className="soft">Services on</p><p className="big">{v.features.length - off}<small> of {v.features.length}</small></p></div></section>
      <Usage v={v} />
      <div className="cols">
        <section className="card"><h2>System</h2><Health h={v.health}>
          <li><span>Failed jobs, last 24 hours{failed > 0 && <small className="soft"> {v.failedJobs.map((j) => `${j.name}: ${j.count}`).join(", ")}</small>}</span><Badge tone={failed ? "warn" : "good"}>{failed || "None"}</Badge></li>
          <li><span>Free disk space</span><Badge tone={v.server.diskFreePercent < LOW ? "bad" : "good"}>{v.server.diskFreePercent}%</Badge></li>
          <li><span>Free memory</span><Badge tone={v.server.memoryFreePercent < LOW ? "warn" : "good"}>{v.server.memoryFreePercent}%</Badge></li>
          <li><span>Running without a restart</span><span>{v.server.upHours < 48 ? `${v.server.upHours} hours` : `${Math.floor(v.server.upHours / 24)} days`}</span></li>
        </Health></section>
        <section className="card"><h2>To do</h2><ul className="plain">
          {open > 0 && <li><a href="/topsolves/requests">Answer {open === 1 ? "1 request" : `${open} requests`}</a></li>}
          {due.map((i) => <li key={i.id}><a href="/topsolves/invoices">{showMonth(i.month)}: {formatAud(i.amountCents)} not paid yet</a></li>)}
          {!open && !due.length && <li className="soft">Nothing to do.</li>}
        </ul></section>
      </div>
    </>
  );
}
