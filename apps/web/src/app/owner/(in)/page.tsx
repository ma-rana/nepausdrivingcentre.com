import { Overview } from "@lms/shared";
import { get, me } from "../../../lib/api";
import { showDate } from "../../../lib/fields";

const USAGE = { INSTRUCTORS: "Instructors", ACTIVE_STUDENTS: "Active students", BRANCHES: "Branches" } as const;
const KIND = { INSTRUCTOR_LICENCE: "Instructor licence", CAR_REGISTRATION: "Car registration", CAR_INSURANCE: "Car insurance" } as const;

export default async function Page() {
  const [{ name }, o] = await Promise.all([me(), get(Overview, "/overview")]);
  return (
    <>
      <h1>Welcome, {name}</h1>
      {o.waitingForApproval > 0 && <p className="notice"><a href="/students?status=PENDING">{o.waitingForApproval} waiting for approval</a></p>}
      <div className="cols">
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
