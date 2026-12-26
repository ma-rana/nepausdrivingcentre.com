import { BookingView, ChangeOutcomeView } from "@lms/shared";
import { get } from "../../../../../lib/api";
import { Field, showTime } from "../../../../../lib/fields";
import { Head } from "../../../../../lib/frame";
import { Form } from "../../../../../lib/forms";
import { LessonBadge, outcomeText } from "../../../../../lib/lessons";
import { approveLesson, cancelLesson, lessonDone, lessonNoShow } from "../../../../../lib/office";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await get(BookingView, `/bookings/${encodeURIComponent(id)}`);
  const open = b.status === "CONFIRMED", started = Date.parse(b.startsAt) <= Date.now(), lesson = b.type === "LESSON";
  const late = open && lesson ? await get(ChangeOutcomeView, `/bookings/${b.id}/change-preview?by=STUDENT`) : null;
  const move = (by: string) => `/students/${b.student.id}/book?moving=${b.id}&by=${by}`;
  return (
    <>
      <Head title={`${lesson ? "Lesson" : "Driving test"}: ${showTime(b.startsAt, b.timeZone)}`}><LessonBadge status={b.status} /></Head>
      <section className="card"><h2>Details</h2>
        <p><a href={`/students/${b.student.id}`}>{b.student.name}</a> with <a href={`/instructors/${b.instructor.id}`}>{b.instructor.name}</a> in the {b.car}</p>
        <p>{showTime(b.startsAt, b.timeZone)} to {showTime(b.endsAt, b.timeZone)}, {b.branch} time</p>
        <p>Pick up: {b.pickup ?? "agreed another way"}</p>
        {b.movedFromId && <p><a href={`/bookings/${b.movedFromId}`}>Moved from an earlier time</a></p>}
        {b.status === "CANCELLED" && <p>Cancelled by the {b.cancelledBy === "STUDENT" ? "student" : "school"}{b.cancelReason && `: ${b.cancelReason}`}</p>}
      </section>
      {b.status === "HELD" && <div className="cols">
        <section className="card"><h2>Confirm this lesson?</h2><p>The time is kept until you answer.</p><Form action={approveLesson.bind(null, b.id)} button="Confirm the lesson" /></section>
        <section className="card"><h2>Say no</h2><p>The student gets the session back.</p><Form action={cancelLesson.bind(null, b.id, "SCHOOL", "FREE")} button="Refuse" quiet><Field label="Reason (the student can see it)" name="reason" max={300} /></Form></section>
      </div>}
      {open && !lesson && <section className="card"><h2>Change</h2><p><a className="button" href={move("SCHOOL")}>Move it</a></p><p>To finish or cancel it, open the order on <a href={`/students/${b.student.id}`}>the student&rsquo;s page</a>.</p></section>}
      {open && lesson && started && <div className="cols">
        <section className="card"><h2>The lesson took place</h2>
          <Form action={lessonDone.bind(null, b.id)} button="Done"><Field label="Minutes lost because the instructor was late" name="lostMinutes" type="number" value={0} hint="They go back to the student" /></Form>
        </section>
        <section className="card"><h2>The student did not come</h2><p>The session stays used.</p><Form action={lessonNoShow.bind(null, b.id)} button="Did not come" quiet /></section>
      </div>}
      {late && <><div className="cols">
        <section className="card"><h2>The student asks for a change</h2>
          <p className="notice">{outcomeText(late)}</p>
          {!started && <p><a className="button" href={move("STUDENT")}>Move it</a></p>}
          <Form action={cancelLesson.bind(null, b.id, "STUDENT", late.kind)} button="Cancel the lesson" quiet>
            <Field label="Reason" name="reason" optional max={300} />
            <label><input type="checkbox" name="excuse" />Sick or emergency: take nothing (needs a reason)</label>
          </Form>
        </section>
        <section className="card"><h2>The school changes it</h2>
          <p className="notice">Always free for the student.</p>
          {!started && <p><a className="button" href={move("SCHOOL")}>Move it</a></p>}
          <Form action={cancelLesson.bind(null, b.id, "SCHOOL", "FREE")} button="Cancel the lesson" quiet><Field label="Reason" name="reason" max={300} /></Form>
        </section>
      </div></>}
    </>
  );
}
