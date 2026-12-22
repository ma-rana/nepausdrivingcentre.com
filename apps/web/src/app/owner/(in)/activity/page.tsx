import { AuditList } from "@lms/shared";
import { get } from "../../../../lib/api";

export default async function Page() {
  const { items } = await get(AuditList, "/audit-log");
  return (
    <>
      <h1>Activity</h1>
      {items.length === 0 ? <p>Changes to students, prices and settings will be listed here.</p> : (
        <div className="card table"><table>
          <thead><tr><th>When</th><th>What</th><th>Record</th></tr></thead>
          <tbody>{items.map((e) => (
            <tr key={e.id}>
              <td>{new Date(e.at).toLocaleString("en-AU", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC</td>
              <td>{e.action}</td><td><code>{e.recordId}</code></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
