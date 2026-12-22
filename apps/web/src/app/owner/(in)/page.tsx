import { ChecklistView, Dashboard, formatAud, Overview } from "@lms/shared";
import { get, me } from "../../../lib/api";
import { showDate, showTime } from "../../../lib/fields";

const USAGE = { INSTRUCTORS: "Instructors", ACTIVE_STUDENTS: "Active students", BRANCHES: "Branches" } as const;
const KIND = { INSTRUCTOR_LICENCE: "Instructor licence", CAR_REGISTRATION: "Car registration", CAR_INSURANCE: "Car insurance" } as const;

export default async function Page() {
  const [{ name }, o, list, d] = await Promise.all([me(), get(Overview, "/overview"), get(ChecklistView, "/checklist"), get(Dashboard, "/dashboard")]);
  const toCheck = list.items.filter((i) => i.side === "TOP_SOLVES" && i.status === "READY_TO_CHECK").length;
  return (
    <>
      <h1>Welcome, {name}</h1>
      {o.waitingForApproval > 0 && <p className="notice"><a href="/students?status=PENDING">{o.waitingForApproval} waiting for approval</a></p>}
      {toCheck > 0 && <p className="notice"><a href="/checklist">{toCheck} {toCheck === 1 ? "part" : "parts"} of the project ready for you to check</a></p>}
      {o.lessonsWaiting.length > 0 && <section className="card"><h2>Lessons to confirm</h2><ul className="plain">{o.lessonsWaiting.map((l) => (
        <li key={l.id}><a href={`/bookings/${l.id}`}>{showTime(l.startsAt, l.timeZone)}</a>: {l.student}</li>
      ))}</ul></section>}
      <div className="cols">
        <section className="card"><h2>Lessons today</h2>{d.today.length === 0 ? <p>None today.</p> : <ul className="plain">{d.today.map((l) => (
          <li key={l.id}><a href={`/bookings/${l.id}`}>{showTime(l.startsAt, l.timeZone)}</a>: {l.student}, with {l.instructor}</li>))}</ul>}</section>
        <section className="card"><h2>This month</h2><ul className="plain"><li>Money in: <strong>{formatAud(d.month.revenueCents)}</strong></li><li>Lessons done: {d.month.completed}</li><li>New students: {d.month.newStudents}</li><li>Cancelled: {d.month.cancelled}. Did not come: {d.month.noShows}</li></ul><a href="/reports">Reports</a></section>
        <section className="card"><h2>Ending soon</h2>
          {o.expiring.length === 0 ? <p>No licence, registration or insurance ends in the next 60 days.</p> : (
            <ul className="plain">{o.expiring.map((e, n) => (
              <li key={n}><a href={`/instructors/${e.instructorId}`}>{e.label}</a>: {KIND[e.kind]}{" "}
                <strong className={e.days <= 14 ? "error" : undefined}>{e.days < 0 ? "ended" : "ends"} {showDate(e.expiresOn)}</strong></li>
            ))}</ul>
          )}
        </section>
        <section className="card"><h2>Your plan</h2>
          <ul className="plain">{o.usage.map((u) => <li key={u.name}>{USAGE[u.name]}: {u.used} of {u.max}</li>)}</ul>
        </section>
      </div>
    </>
  );
}
