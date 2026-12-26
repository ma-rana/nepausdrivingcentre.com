import { InstructorList } from "@lms/shared";
import { get } from "../../../../lib/api";
import { showDate } from "../../../../lib/fields";
import { Badge, Empty, Head, Person } from "../../../../lib/frame";

export default async function Page() {
  const { items } = await get(InstructorList, "/instructors");
  return (
    <>
      <Head title="Instructors"><a className="button" href="/instructors/new">Add an instructor</a></Head>
      {items.length === 0 ? <section className="card"><Empty title="No instructors yet" /></section> : (
        <div className="card table"><table>
          <thead><tr><th>Name</th><th>Branch</th><th>Active students</th><th className="wide-only">Cars</th><th>Licence ends</th></tr></thead>
          <tbody>{items.map((i) => (
            <tr key={i.id}><td><Person name={i.name}><a href={`/instructors/${i.id}`}>{i.name}</a> {!i.active && <Badge tone="plain">Left</Badge>}</Person></td><td>{i.branch}</td>
              <td>{i.students} of {i.maxStudents}</td><td className="wide-only">{i.cars.join(", ") || "None"}</td><td>{showDate(i.licenceExpiresOn)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
