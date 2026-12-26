import { ChecklistView, Dashboard, formatAud, Overview } from "@lms/shared";
import { get, me } from "../../../lib/api";
import { showDate, showTime } from "../../../lib/fields";
import { Badge, Columns, Empty, Head, Meter, Tile } from "../../../lib/frame";
import { LessonBadge } from "../../../lib/lessons";

const USAGE = { INSTRUCTORS: "Instructors", ACTIVE_STUDENTS: "Active students", BRANCHES: "Branches" } as const;
const KIND = { INSTRUCTOR_LICENCE: "Instructor licence", CAR_REGISTRATION: "Car registration", CAR_INSURANCE: "Car insurance" } as const;

export default async function Page() {
  const [{ name }, o, list, d] = await Promise.all([me(), get(Overview, "/overview"), get(ChecklistView, "/checklist"), get(Dashboard, "/dashboard")]);
  const toCheck = list.items.filter((i) => i.side === "TOP_SOLVES" && i.status === "READY_TO_CHECK").length;
  const clock = (iso: string, timeZone: string) => new Date(iso).toLocaleTimeString("en-AU", { timeZone, hour: "numeric", minute: "2-digit" });
  const short = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-AU", { timeZone: "UTC", day: "numeric", month: "short" });
  return (
    <>
      <Head title={`Welcome, ${name}`} about={new Date().toLocaleDateString("en-AU", { timeZone: d.today[0]?.timeZone ?? "Australia/Perth", weekday: "long", day: "numeric", month: "long" })}><a className="button quiet" href="/students/new">Add a student</a><a className="button" href="/calendar">Open the calendar</a></Head>
      {o.waitingForApproval > 0 && <p className="notice warn"><a href="/students?status=PENDING">{o.waitingForApproval} waiting for approval</a></p>}
      {toCheck > 0 && <p className="notice"><a href="/checklist">{toCheck} {toCheck === 1 ? "part" : "parts"} of the project ready for you to check</a></p>}
      {o.lessonsWaiting.length > 0 && <section className="card"><h2>Lessons to confirm</h2><ul className="plain">{o.lessonsWaiting.map((l) => (
        <li key={l.id}><a href={`/bookings/${l.id}`}>{showTime(l.startsAt, l.timeZone)}</a>: {l.student}</li>
      ))}</ul></section>}
      <div className="tiles">
        <Tile label="Money in" href="/reports" value={formatAud(d.month.revenueCents)} note="This month" />
        <Tile label="Lessons done" value={d.month.completed} note="This month" />
        <Tile label="New students" href="/students" value={d.month.newStudents} note="This month" />
        <Tile label="Did not come" value={d.month.noShows} note={`${d.month.cancelled} cancelled this month`} />
      </div>
      <div className="cols">
        <section className="card"><h2>Lessons today</h2>{d.today.length === 0 ? <Empty title="No lessons today" /> : <ul className="agenda">{d.today.map((l) => (
          <li key={l.id}><time>{clock(l.startsAt, l.timeZone)}</time><span><a href={`/bookings/${l.id}`}>{l.student}</a><span className="soft">with {l.instructor}</span></span><LessonBadge status={l.status} /></li>))}</ul>}</section>
        <section className="card"><h2>Lessons done each week</h2>{d.weeks.every((w) => !w.lessons) ? <Empty title="No finished lessons yet"><p className="soft">The last 8 weeks appear here.</p></Empty> : <Columns unit="lessons" items={d.weeks.map((w) => ({ label: short(w.from), value: w.lessons }))} />}</section>
        <section className="card"><h2>Ending soon</h2>
          {o.expiring.length === 0 ? <Empty title="Nothing ends soon"><p className="soft">No licence, registration or insurance ends in the next 60 days.</p></Empty> : (
            <ul className="plain">{o.expiring.map((e, n) => (
              <li key={n} className="between"><span><a href={`/instructors/${e.instructorId}`}>{e.label}</a><br /><span className="soft">{KIND[e.kind]}</span></span>
                <Badge tone={e.days < 0 ? "bad" : e.days <= 14 ? "warn" : "plain"}>{e.days < 0 ? "Ended" : "Ends"} {showDate(e.expiresOn)}</Badge></li>
            ))}</ul>
          )}
        </section>
        <section className="card"><h2>Your plan</h2>
          <ul className="plain">{o.usage.map((u) => <li key={u.name}><div className="between"><span>{USAGE[u.name]}</span><span>{u.used} of {u.max}</span></div><Meter used={u.used} max={u.max} /></li>)}</ul>
        </section>
      </div>
    </>
  );
}
