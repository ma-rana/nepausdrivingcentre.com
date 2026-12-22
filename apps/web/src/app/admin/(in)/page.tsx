import { SecurityOverview } from "@lms/shared";
import { get } from "../../../lib/api";

const Line = ({ bad, children }: { bad: boolean; children: React.ReactNode }) => <li className={bad ? "error" : undefined}>{children}</li>;
export default async function Page() {
  const { day, locked, health: h } = await get(SecurityOverview, "/admin/overview");
  return (
    <>
      <h1>Overview</h1>
      <div className="cols">
        <section className="card"><h2>Last 24 hours</h2><ul className="plain">
          <li>Logins: {day.logins}</li><Line bad={day.failedLogins >= 10}><a href="/logins?type=LOGIN_FAILED">Failed logins</a>: {day.failedLogins}</Line><Line bad={day.tooMany > 0}><a href="/logins?type=TOO_MANY_ATTEMPTS">Stopped after too many attempts</a>: {day.tooMany}</Line>
          <li><a href="/logins?type=EXPORT">Data exports</a>: {day.exports}</li><li>Locked accounts now: {locked}</li></ul></section>
        <section className="card"><h2>Health</h2><ul className="plain">
          <li>Portal and database: working</li><Line bad={!h.worker}>Emails and reminders: {h.worker ? "working" : "stopped"}</Line><Line bad={h.failedJobs > 0}>Failed background jobs today: {h.failedJobs}</Line><Line bad={h.paymentProblems > 0}>Payments that did not match, last 30 days: {h.paymentProblems}</Line></ul></section>
      </div>
      <br /><section className="card"><h2>Find an account</h2><form action="/account" className="row"><input name="id" aria-label="Account number" placeholder="Account number" required /><button>Open</button></form><p className="soft">Accounts are shown by number, never by name.</p></section>
    </>
  );
}
