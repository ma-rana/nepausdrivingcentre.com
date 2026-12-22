import { RATINGS, type Progress } from "@lms/shared";
import { showDate } from "./fields";

export function ProgressCard({ progress: p }: { progress: Progress }) {
  return (
    <section className="card"><h2>Driving progress</h2>
      <p>{p.ready ? <strong>Every skill is independent.</strong> : `${p.skills.filter((s) => s.rating === 4).length} of ${p.skills.length} skills independent.`} {p.lessons} {p.lessons === 1 ? "lesson" : "lessons"} done.</p>
      <details><summary>Skills</summary><ul className="plain">{p.skills.map((s) => <li key={s.id}>{s.name}: {s.rating ? `${RATINGS[s.rating]} (${showDate(s.ratedOn!)})` : "Not started"}</li>)}</ul></details>
      {p.reports.length > 0 && <details><summary>Lesson notes</summary><ul className="plain">{p.reports.map((r) => (
        <li key={r.bookingId}><a href={`/bookings/${r.bookingId}`}>{showDate(r.date)}</a>{r.feedback && `: ${r.feedback}`}{r.next && <span className="soft"> Next: {r.next}</span>}</li>
      ))}</ul></details>}
      <p className="soft">This is not an official log book.</p>
    </section>
  );
}
