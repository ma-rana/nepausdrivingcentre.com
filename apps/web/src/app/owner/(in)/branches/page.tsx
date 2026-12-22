import { BranchList } from "@lms/shared";
import { get } from "../../../../lib/api";

export default async function Page() {
  const { items } = await get(BranchList, "/branches");
  return (
    <>
      <div className="row"><h1>Branches</h1><a className="button" href="/branches/new">Add a branch</a></div>
      {items.length === 0 ? <p>No branches yet.</p> : (
        <div className="card table"><table>
          <thead><tr><th>Name</th><th>State</th><th>Time zone</th><th>Phone</th></tr></thead>
          <tbody>{items.map((b) => (
            <tr key={b.id}><td><a href={`/branches/${b.id}`}>{b.name}</a>{b.status === "CLOSED" && " (closed)"}</td><td>{b.state}</td><td>{b.timeZone}</td><td>{b.phone}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
