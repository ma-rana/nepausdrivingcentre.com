import { AdminAuditList } from "@lms/shared";
import { get } from "../../../../lib/api";

const show = (v: unknown) => (v && typeof v === "object" ? Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => `${k}: ${typeof x === "object" ? JSON.stringify(x) : String(x)}`).join("; ") : "");
export default async function Page({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const { cursor } = await searchParams, { items, nextCursor } = await get(AdminAuditList, `/admin/audit-log${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  return (
    <>
      <h1>Audit trail</h1><p>Every change in this school. Nobody can edit or delete an entry. Written reasons are hidden, because they may hold a name.</p>
      {items.length === 0 ? <p>Nothing here yet.</p> : <div className="card table"><table><thead><tr><th>When (Perth)</th><th>Who</th><th>What</th><th>Details</th></tr></thead><tbody>{items.map((e) => (
        <tr key={e.id}><td>{new Date(e.at).toLocaleString("en-AU", { timeZone: "Australia/Perth", dateStyle: "medium", timeStyle: "short" })}</td>
          <td>{e.actorType === "USER" && e.actorId ? <a href={`/account?id=${e.actorId}`}>{e.actorId.slice(-8)}</a> : e.actorType === "SYSTEM" ? "The system" : "An admin"}</td>
          <td>{e.action}{e.recordId && <><br /><span className="soft">{e.recordType} {e.recordId.slice(-8)}</span></>}</td>
          <td>{show(e.before) && <>Before: {show(e.before)}<br /></>}{show(e.after) && <>Now: {show(e.after)}<br /></>}{e.hasReason && "A reason was written."}</td></tr>))}</tbody></table></div>}
      {nextCursor && <a href={`/audit?cursor=${nextCursor}`}>Older</a>}
    </>
  );
}
