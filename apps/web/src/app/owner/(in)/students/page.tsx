import { StudentList, StudentStatus } from "@lms/shared";
import { get } from "../../../../lib/api";
import { STATUS, StudentBadge } from "../../../../lib/fields";
import { Empty, Head, Person } from "../../../../lib/frame";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const status = StudentStatus.safeParse(q.status).data;
  const query = (o: Record<string, string | undefined>) => new URLSearchParams(Object.entries(o).flatMap(([k, v]) => (v ? [[k, v]] : [])));
  const { items, nextCursor } = await get(StudentList, `/students?${query({ status, cursor: q.after })}`);
  return (
    <>
      <Head title="Students"><a className="button" href="/students/new">Add a student</a></Head>
      <nav className="tabs" aria-label="Status"><a href="/students" aria-current={status ? undefined : "page"}>All</a>{StudentStatus.options.map((s) => (
        <a key={s} href={`/students?status=${s}`} aria-current={s === status ? "page" : undefined}>{STATUS[s]}</a>
      ))}</nav>
      {items.length === 0 ? <section className="card"><Empty title="No students here" /></section> : (
        <div className="card table"><table>
          <thead><tr><th>Name</th><th className="wide-only">Email</th><th>Branch</th><th>Status</th></tr></thead>
          <tbody>{items.map((s) => (
            <tr key={s.id}><td><Person name={s.name}><a href={`/students/${s.id}`}>{s.name}</a></Person></td><td className="wide-only">{s.email}</td><td>{s.branch}</td><td><StudentBadge status={s.status} /></td></tr>
          ))}</tbody>
        </table></div>
      )}
      {nextCursor && <p><a href={`/students?${query({ status, after: nextCursor })}`}>More</a></p>}
    </>
  );
}
