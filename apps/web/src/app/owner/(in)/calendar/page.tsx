import { addDays, BookingList, branchToday, InstructorList, weekdayOf } from "@lms/shared";
import { z } from "zod";
import { get } from "../../../../lib/api";
import { showDate } from "../../../../lib/fields";
import { Head } from "../../../../lib/frame";
import { LESSON_STATUS } from "../../../../lib/lessons";

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const clock = (iso: string, timeZone: string) => new Date(iso).toLocaleTimeString("en-AU", { timeZone, hour: "numeric", minute: "2-digit" });

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const { items: instructors } = await get(InstructorList, "/instructors");
  const chosen = instructors.find((i) => i.id === q.instructor)?.id ?? "";
  const oneDay = q.view === "day";
  const today = branchToday("Australia/Perth");
  const date = z.iso.date().safeParse(q.date).data ?? today;
  const from = oneDay ? date : addDays(date, 1 - weekdayOf(date)), days = oneDay ? 1 : 7;
  const { items } = await get(BookingList, `/bookings?from=${from}&days=${days}${chosen ? `&instructorId=${chosen}` : ""}`);
  const link = (o: Record<string, string>) => `/calendar?${new URLSearchParams({ date, view: oneDay ? "day" : "week", ...(chosen ? { instructor: chosen } : {}), ...o })}`;
  const branches = new Set(items.map((b) => b.branch)).size;
  return (
    <>
      <Head title="Calendar" about={oneDay ? showDate(from) : `${showDate(from)} to ${showDate(addDays(from, 6))}`}>
        <div className="tabs"><a href={link({ view: "day" })} aria-current={oneDay ? "page" : undefined}>Day</a><a href={link({ view: "week" })} aria-current={oneDay ? undefined : "page"}>Week</a></div>
      </Head>
      <div className="row toolbar">
        <div className="row"><a className="button quiet" href={link({ date: addDays(from, -days) })}>Earlier</a><a className="button quiet" href={link({ date: today })}>Today</a><a className="button quiet" href={link({ date: addDays(from, days) })}>Later</a></div>
        <form method="get" className="row"><input type="hidden" name="date" value={date} readOnly /><input type="hidden" name="view" value={oneDay ? "day" : "week"} readOnly />
          <select name="instructor" defaultValue={chosen} aria-label="Instructor"><option value="">All instructors</option>{instructors.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <button className="quiet">Show</button></form>
      </div>
      <div className={oneDay ? "week one" : "week"}>{Array.from({ length: days }, (_, n) => addDays(from, n)).map((d) => (
        <section key={d} className={d === today ? "day today" : "day"}><h2>{DAY[weekdayOf(d) - 1]} <span>{showDate(d).replace(/ \d{4}$/, "")}{d === today && ", today"}</span></h2>
          {items.every((b) => b.date !== d) ? <p className="soft">No lessons</p> : items.filter((b) => b.date === d).map((b) => (
            <a key={b.id} className={`lesson ${b.status.toLowerCase()}`} href={`/bookings/${b.id}`}><strong>{clock(b.startsAt, b.timeZone)}{branches > 1 && <small> {b.branch}</small>}</strong><span>{b.student.name}</span>
              <span className="soft">{b.type === "TEST" && "Driving test, "}{b.instructor.name}</span>{b.status !== "CONFIRMED" && <span className="state">{LESSON_STATUS[b.status]}</span>}</a>
          ))}
        </section>
      ))}</div>
    </>
  );
}
