import { StudentList } from "@lms/shared";
import { get } from "../../../../lib/api";

export default async function Page({ searchParams }: { searchParams: Promise<{ after?: string }> }) {
  const { after } = await searchParams;
  const { items, nextCursor } = await get(StudentList, `/students${after ? `?cursor=${encodeURIComponent(after)}` : ""}`);
  return (
    <>
      <h1>Students</h1>
      {items.length === 0 ? <p>No students yet.</p> : (
        <div className="card table"><table>
          <thead><tr><th>Name</th><th>Email</th><th>Branch</th><th>Status</th></tr></thead>
          <tbody>{items.map((s) => (
            <tr key={s.id}><td>{s.name}</td><td>{s.email}</td><td>{s.branch}</td><td>{s.status.toLowerCase().replace("_", " ")}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {nextCursor && <p><a href={`/students?after=${nextCursor}`}>More</a></p>}
    </>
  );
}
