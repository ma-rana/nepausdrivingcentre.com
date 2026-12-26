import { SecurityOverview } from "@lms/shared";
import { get } from "../../../lib/api";
import { Badge, Head, Tile } from "../../../lib/frame";

const Line = ({ bad, label, children }: { bad: boolean; label: string; children: React.ReactNode }) => <li><span>{label}</span><Badge tone={bad ? "bad" : "good"}>{children}</Badge></li>;
export default async function Page() {
  const { day, locked, health: h } = await get(SecurityOverview, "/admin/overview");
  return (
    <>
      <Head title="Overview" about="The last 24 hours" />
      <div className="tiles">
        <Tile label="Logins" href="/logins" value={day.logins} />
        <Tile label="Failed logins" href="/logins?type=LOGIN_FAILED" value={day.failedLogins}>{day.failedLogins >= 10 && <Badge tone="bad">More than usual</Badge>}</Tile>
        <Tile label="Stopped after too many attempts" href="/logins?type=TOO_MANY_ATTEMPTS" value={day.tooMany}>{day.tooMany > 0 && <Badge tone="warn">Look at these</Badge>}</Tile>
        <Tile label="Data exports" href="/logins?type=EXPORT" value={day.exports} />
        <Tile label="Locked accounts" value={locked} note="Now" />
      </div>
      <div className="cols">
        <section className="card"><h2>Health</h2><ul className="plain health">
          <Line bad={false} label="Portal and database">Working</Line><Line bad={!h.worker} label="Emails and reminders">{h.worker ? "Working" : "Stopped"}</Line><Line bad={h.failedJobs > 0} label="Failed background jobs today">{h.failedJobs || "None"}</Line><Line bad={h.paymentProblems > 0} label="Payments that did not match, last 30 days">{h.paymentProblems || "None"}</Line></ul></section>
        <section className="card"><h2>Find an account</h2><form action="/account" className="row"><input name="id" aria-label="Account number" placeholder="Account number" required /><button>Open</button></form><p className="soft">Accounts are shown by number, never by name.</p></section>
      </div>
    </>
  );
}
