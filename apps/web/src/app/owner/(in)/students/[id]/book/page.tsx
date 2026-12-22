import { Availability, BookingView, ChangeOutcomeView, StudentDetail, addDays, branchToday } from "@lms/shared";
import { z } from "zod";
import { api, get } from "../../../../../../lib/api";
import { Field, Select, showDate, showTime } from "../../../../../../lib/fields";
import { Form } from "../../../../../../lib/forms";
import { outcomeText } from "../../../../../../lib/lessons";
import { bookLesson, moveLesson } from "../../../../../../lib/office";

/** Books a lesson, or moves one when the address has ?moving=. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params, q = await searchParams;
  const s = await get(StudentDetail, `/students/${encodeURIComponent(id)}`);
  const moving = q.moving ? await get(BookingView, `/bookings/${encodeURIComponent(q.moving)}`) : null;
  const by = q.by === "SCHOOL" ? "SCHOOL" : "STUDENT";
  const outcome = moving ? await get(ChangeOutcomeView, `/bookings/${moving.id}/change-preview?by=${by}`) : null;
  const pickup = s.addresses.find((a) => a.id === (q.pickup ?? moving?.pickupId))?.id ?? (q.pickup === "" ? null : s.addresses[0]?.id ?? null);
  const override = q.override === "1";
  const from = z.iso.date().safeParse(q.from).data;
  const ask = new URLSearchParams({
    studentId: s.id, ...(from ? { from } : {}), ...(pickup ? { pickupId: pickup } : {}), ...(override ? { override: "1" } : {}),
    ...(moving ? { movingId: moving.id, minutes: String((Date.parse(moving.endsAt) - Date.parse(moving.startsAt)) / 60_000) } : {}),
  });
  const free = await api(Availability, `/availability?${ask}`);
  const keep = { ...(moving ? { moving: moving.id, by } : {}), pickup: pickup ?? "", ...(override ? { override: "1" } : {}) };
  const page = (date: string) => `/students/${s.id}/book?${new URLSearchParams({ ...keep, from: date })}`;
  const first = free.ok ? free.data.days[0]!.date : "";
  const action = moving && outcome ? moveLesson.bind(null, moving.id, by, outcome.kind, pickup) : bookLesson.bind(null, s.id, pickup);
  return (
    <>
      <h1>{moving ? "Move the lesson" : "Book a lesson"}: <a href={`/students/${s.id}`}>{s.name}</a></h1>
      {moving && outcome && <p className="notice">Now: {showTime(moving.startsAt, moving.timeZone)}. {moving.type === "TEST" ? "Moving a driving test is free here." : outcomeText(outcome)}</p>}
      <form method="get" className="card">
        {moving && <><input type="hidden" name="moving" value={moving.id} readOnly />
          <Select label="Who asked?" name="by" value={by}><option value="STUDENT">The student</option><option value="SCHOOL">The school</option></Select></>}
        <Select label="Pick up at" name="pickup" value={pickup ?? ""}>{s.addresses.map((a) => <option key={a.id} value={a.id}>{a.label}: {a.street}, {a.suburb}</option>)}<option value="">Agreed another way</option></Select>
        <Field label="From" name="from" type="date" value={from ?? first} optional />
        <label><input type="checkbox" name="override" value="1" defaultChecked={override} />Also show times outside the booking limits (needs a reason)</label>
        <button className="quiet">Show times</button>
      </form>
      {!free.ok ? <p className="error" role="alert">{free.message}</p> : (
        <section className="card"><h2>Free times, {s.branch.name} time</h2>
          <p className="row">{first > branchToday(free.data.timeZone) && <a href={page(addDays(first, -7))}>Earlier</a>}<a href={page(addDays(first, 7))}>Later</a></p>
          {free.data.days.every((d) => d.times.length === 0) ? <p>No free times in this week.</p> : (
            <Form action={action} button={moving ? "Move the lesson here" : "Book"}>
              {free.data.days.filter((d) => d.times.length).map((d) => (
                <fieldset key={d.date}><legend>{showDate(d.date)}</legend><div className="slots">{d.times.map((t) => (
                  <label key={t}><input type="radio" name="startsAt" value={t} required />{new Date(t).toLocaleTimeString("en-AU", { timeZone: free.data.timeZone, hour: "numeric", minute: "2-digit" })}</label>
                ))}</div></fieldset>
              ))}
              {override && <Field label="Reason to pass the limits" name="overrideReason" max={300} />}
              {moving && <><Field label="Reason" name="reason" optional={by === "STUDENT"} max={300} />
                {by === "STUDENT" && moving.type === "LESSON" && <label><input type="checkbox" name="excuse" />Sick or emergency: take nothing (needs a reason)</label>}</>}
            </Form>
          )}
        </section>
      )}
    </>
  );
}
