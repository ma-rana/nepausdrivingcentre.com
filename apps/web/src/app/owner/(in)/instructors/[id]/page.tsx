import { InstructorDetail, InstructorList } from "@lms/shared";
import { get } from "../../../../../lib/api";
import { CarFields, Field, InstructorFields, Period, Select, showDate, showTime, Times } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import {
  addCar, addCarTimeOff, addTimeOff, clearDay, moveStudents, removeTimeOff, saveAreas, saveCar, saveDay, saveHours, saveInstructor, setInstructorActive,
} from "../../../../../lib/office";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [i, all] = await Promise.all([get(InstructorDetail, `/instructors/${encodeURIComponent(id)}`), get(InstructorList, "/instructors")]);
  const others = all.items.filter((o) => o.active && o.branchId === i.branchId && o.id !== i.id);
  const TimeOffList = ({ items }: { items: typeof i.timeOff }) => items.length === 0 ? <p>None planned.</p> : (
    <ul className="plain">{items.map((t) => (
      <li key={t.id} className="row"><span>{showTime(t.startsAt, i.timeZone)} to {showTime(t.endsAt, i.timeZone)}{t.reason && ` (${t.reason})`}</span>
        <Form action={removeTimeOff.bind(null, i.id, t.id)} button="Remove" quiet /></li>
    ))}</ul>
  );
  return (
    <>
      <h1>{i.name}</h1>
      <p>{i.active ? "Active" : "Has left"} · {i.branch} · {i.students} of {i.maxStudents} active students · <a href={`mailto:${i.email}`}>{i.email}</a></p>
      <p className="soft">All times are {i.branch} time.</p>
      <div className="cols">
        <section className="card"><h2>Weekly hours</h2>
          <Form action={saveHours.bind(null, i.id)} button="Save hours">
            {DAYS.map((name, n) => (
              <fieldset key={name}><legend>{name}</legend>
                <Times name={`d${n + 1}`} rows={2} ranges={i.hours.filter((h) => h.weekday === n + 1)} /></fieldset>
            ))}
          </Form>
        </section>
        <div>
          <section className="card"><h2>One different day</h2>
            {i.days.length > 0 && <ul className="plain">{i.days.map((d) => (
              <li key={d.date} className="row"><span>{showDate(d.date)}: {d.ranges.map((r) => `${r.startTime} to ${r.endTime}`).join(", ") || "not working"}</span>
                <Form action={clearDay.bind(null, i.id, d.date)} button="Use weekly hours" quiet /></li>
            ))}</ul>}
            <Form key={i.days.length} action={saveDay.bind(null, i.id)} button="Save day">
              <Field label="Date" name="date" type="date" />
              <fieldset><legend>Hours</legend><Times name="day" rows={2} ranges={[]} /></fieldset>
              <label><input type="checkbox" name="off" />Not working</label>
            </Form>
          </section>
          <br />
          <section className="card"><h2>Time off</h2>
            <TimeOffList items={i.timeOff} />
            <details><summary>Add time off</summary><Form key={i.timeOff.length} action={addTimeOff.bind(null, i.id)} button="Add"><Period /></Form></details>
          </section>
          <br />
          <section className="card"><h2>Suburbs</h2>
            <Form action={saveAreas.bind(null, i.id)} button="Save suburbs">
              <label>One on each line, with the postcode
                <textarea name="areas" rows={5} placeholder="Morley 6062" defaultValue={i.areas.map((a) => `${a.suburb} ${a.postcode}`).join("\n")} /></label>
            </Form>
          </section>
        </div>
      </div>
      <br />
      <section className="card"><h2>Cars</h2>
        {i.vehicles.length === 0 && <p>No car yet. Lessons can only be booked with a car.</p>}
        {i.vehicles.map((c) => (
          <details key={c.id}><summary>{c.name} · {c.registration} · {c.transmission.toLowerCase()}{!c.active && " · not in use"}</summary>
            <Form action={saveCar.bind(null, c.id)} button="Save car"><CarFields c={c} /></Form>
            <h3>Service days and repairs</h3>
            <TimeOffList items={c.timeOff} />
            <Form key={c.timeOff.length} action={addCarTimeOff.bind(null, c.id)} button="Add"><Period /></Form>
          </details>
        ))}
        <details><summary>Add a car</summary><Form key={i.vehicles.length} action={addCar.bind(null, i.id)} button="Add car"><CarFields /></Form></details>
      </section>
      <section className="card"><h2>Details</h2><Form action={saveInstructor.bind(null, i.id)} button="Save"><InstructorFields i={i} /></Form></section>
      <section className="card"><h2>Leaving the school</h2>
        {i.active ? (
          <>
            {others.length > 0 && <Form action={moveStudents.bind(null, i.id)} button="Move all students" quiet>
              <Select label="Move their students to" name="toInstructorId">{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
            </Form>}
            <p>Their login stops working at once. Their history stays.</p>
            <Form action={setInstructorActive.bind(null, i.id, false)} button="This instructor has left" quiet />
          </>
        ) : <Form action={setInstructorActive.bind(null, i.id, true)} button="They are back" />}
      </section>
    </>
  );
}
