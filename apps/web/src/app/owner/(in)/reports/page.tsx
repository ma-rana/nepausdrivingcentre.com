import { addDays, BranchList, branchToday, formatAud, Report, type ExportKind } from "@lms/shared";
import type { z } from "zod";
import { get } from "../../../../lib/api";
import { Field, showTime } from "../../../../lib/fields";
import { hours } from "../../../../lib/lessons";

type Kind = z.output<typeof ExportKind>;
const day = (v: string | undefined, other: string) => (v && /^\d{4}-\d\d-\d\d$/.test(v) ? v : other);
export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; branch?: string }> }) {
  const q = await searchParams, today = branchToday("Australia/Perth"), { items: branches } = await get(BranchList, "/branches"), branch = branches.find((b) => b.id === q.branch);
  let to = day(q.to, today), from = day(q.from, `${today.slice(0, 7)}-01`);
  if (from > to) [from, to] = [to, from];
  if (addDays(from, 366) < to) from = addDays(to, -366); // at most one year
  const r = await get(Report, `/reports?from=${from}&to=${to}${branch ? `&branchId=${branch.id}` : ""}`);
  const File = ({ what, name = "Download (CSV)" }: { what: Kind; name?: string }) => (
    <form action="/exports" method="post"><input type="hidden" name="what" value={what} /><input type="hidden" name="from" value={from} /><input type="hidden" name="to" value={to} /><input type="hidden" name="branchId" value={branch?.id ?? ""} /><button className="quiet">{name}</button></form>
  );
  return (
    <>
      <h1>Reports</h1>
      <form className="card"><div className="grid"><Field label="From" name="from" type="date" value={from} /><Field label="Until" name="to" type="date" value={to} />
        <label>Branch<select name="branch" defaultValue={branch?.id ?? ""}><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div><button>Show</button></form>
      <div className="cols">
        <section className="card"><h2>Money in</h2><p><strong>{formatAud(r.totalCents)}</strong>{r.refundsCents > 0 && ` after ${formatAud(r.refundsCents)} paid back`}</p>
          {r.revenue.length > 0 && <div className="table"><table><thead><tr><th>Item</th><th>Sold</th><th>Amount</th></tr></thead><tbody>{r.revenue.map((i) => <tr key={i.what}><td>{i.what}</td><td>{i.sold}</td><td>{formatAud(i.cents)}</td></tr>)}</tbody></table></div>}<br /><File what="REVENUE" /></section>
        <section className="card"><h2>Lessons by instructor</h2>
          {r.instructors.length === 0 ? <p>No lessons in this period.</p> : <div className="table"><table><thead><tr><th>Name</th><th>Done</th><th>Time</th><th>Did not come</th><th>Cancelled</th></tr></thead><tbody>{r.instructors.map((i, n) => <tr key={n}><td>{i.name}</td><td>{i.completed}</td><td>{hours(i.minutes)}</td><td>{i.noShows}</td><td>{i.cancelled}</td></tr>)}</tbody></table></div>}<br /><File what="BY_INSTRUCTOR" /></section>
        <section className="card"><h2>Lesson time still owed now</h2>
          {r.unused.length === 0 ? <p>None.</p> : <><p><strong>{hours(r.unused.reduce((s, u) => s + u.minutes, 0))}</strong>, worth {formatAud(r.unused.reduce((s, u) => s + u.valueCents, 0))}</p><ul className="plain">{r.unused.slice(0, 20).map((u) => <li key={u.studentId}><a href={`/students/${u.studentId}`}>{u.student}</a>: {hours(u.minutes)}</li>)}</ul></>}<File what="UNUSED_CREDIT" /></section>
        <section className="card"><h2>Did not come</h2>
          {r.noShows.length === 0 ? <p>Nobody in this period.</p> : <ul className="plain">{r.noShows.map((n) => <li key={n.bookingId}><a href={`/bookings/${n.bookingId}`}>{showTime(n.startsAt, n.timeZone)}</a>: {n.student}, with {n.instructor}</li>)}</ul>}</section>
      </div><br />
      <section className="card"><h2>Download records</h2><p>These files hold personal details. Keep them safe, and delete them when you are done. Each download is recorded.</p>
        <div className="row"><File what="STUDENTS" name="All students" /><File what="BOOKINGS" name="Lessons in this period" /><File what="PAYMENTS" name="Payments in this period" /></div></section>
    </>
  );
}
