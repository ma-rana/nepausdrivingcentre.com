import { StudentList, StudentStatus } from "@lms/shared";
import { get } from "../../../../lib/api";
import { STATUS } from "../../../../lib/fields";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const status = StudentStatus.safeParse(q.status).data;
  const query = (o: Record<string, string | undefined>) => new URLSearchParams(Object.entries(o).flatMap(([k, v]) => (v ? [[k, v]] : [])));
  const { items, nextCursor } = await get(StudentList, `/students?${query({ status, cursor: q.after })}`);
  return (
    <>
      <div className="row"><h1>Students</h1><a className="button" href="/students/new">Add a student</a></div>
      <p className="row"><a href="/students">All</a>{StudentStatus.options.map((s) => (
        <a key={s} href={`/students?status=${s}`} aria-current={s === status ? "page" : undefined}>{STATUS[s]}</a>
      ))}</p>
      {items.length === 0 ? <p>No students here.</p> : (
        <div className="card table"><table>
          <thead><tr><th>Name</th><th>Email</th><th>Branch</th><th>Status</th></tr></thead>
          <tbody>{items.map((s) => (
            <tr key={s.id}><td><a href={`/students/${s.id}`}>{s.name}</a></td><td>{s.email}</td><td>{s.branch}</td><td>{STATUS[s.status]}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {nextCursor && <p><a href={`/students?${query({ status, after: nextCursor })}`}>More</a></p>}
    </>
  );
}
