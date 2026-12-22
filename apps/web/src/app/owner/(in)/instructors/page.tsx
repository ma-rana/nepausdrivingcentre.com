import { InstructorList } from "@lms/shared";
import { get } from "../../../../lib/api";
import { showDate } from "../../../../lib/fields";

export default async function Page() {
  const { items } = await get(InstructorList, "/instructors");
  return (
    <>
      <div className="row"><h1>Instructors</h1><a className="button" href="/instructors/new">Add an instructor</a></div>
      {items.length === 0 ? <p>No instructors yet.</p> : (
        <div className="card table"><table>
          <thead><tr><th>Name</th><th>Branch</th><th>Active students</th><th>Cars</th><th>Licence ends</th></tr></thead>
          <tbody>{items.map((i) => (
            <tr key={i.id}><td><a href={`/instructors/${i.id}`}>{i.name}</a>{!i.active && " (left)"}</td><td>{i.branch}</td>
              <td>{i.students} of {i.maxStudents}</td><td>{i.cars.join(", ") || "None"}</td><td>{showDate(i.licenceExpiresOn)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
