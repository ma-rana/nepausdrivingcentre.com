import { SecurityList } from "@lms/shared";
import { get } from "../../../../lib/api";

const WHAT: Record<string, string> = {
  LOGIN: "Login", LOGIN_FAILED: "Failed login", TOO_MANY_ATTEMPTS: "Too many attempts", TWO_STEP_FAILED: "Wrong two-step code", TWO_STEP_SET_UP: "Two-step login set up", BACKUP_CODE_USED: "Backup code used",
  PASSWORD_RESET: "Password changed", REFRESH_TOKEN_REUSED: "Old login used again", LOGOUT_ALL: "Logged out everywhere", ACCOUNT_DELETED: "Account deleted", EXPORT: "Data export",
  DEVICE_TRUSTED: "Computer trusted for 30 days", DEVICES_FORGOTTEN: "Trusted computers removed", BACKUP_CODES_RENEWED: "New backup codes", TWO_STEP_MOVED: "Two-step login moved to a new phone",
};
export default async function Page({ searchParams }: { searchParams: Promise<{ type?: string; accountId?: string; cursor?: string }> }) {
  const { type, accountId, cursor } = await searchParams, keep = new URLSearchParams({ ...(type ? { type } : {}), ...(accountId ? { accountId } : {}) }), q = new URLSearchParams(keep);
  if (cursor) q.set("cursor", cursor);
  const { items, nextCursor } = await get(SecurityList, `/admin/security-events?${q}`);
  return (
    <>
      <h1>Logins and security</h1>
      <nav className="row"><a href="/logins" aria-current={type ? undefined : "page"}>All</a>{["LOGIN_FAILED", "TOO_MANY_ATTEMPTS", "EXPORT"].map((t) => <a key={t} href={`/logins?type=${t}`} aria-current={t === type ? "page" : undefined}>{WHAT[t]}</a>)}</nav><br />
      {items.length === 0 ? <p>Nothing here.</p> : <div className="card table"><table><thead><tr><th>When (Perth)</th><th>What</th><th>Account</th><th>From</th></tr></thead><tbody>{items.map((e) => (
        <tr key={e.id}><td>{new Date(e.at).toLocaleString("en-AU", { timeZone: "Australia/Perth", dateStyle: "medium", timeStyle: "short" })}</td>
          <td className={e.success ? undefined : "error"}>{WHAT[e.type] ?? e.type}{e.type === "EXPORT" && `: ${String(e.detail.what)}, ${String(e.detail.rows)} rows`}</td>
          <td>{e.accountId ? <a href={`/account?id=${e.accountId}`}>{e.accountId.slice(-8)}</a> : e.detail.admin ? "An admin" : "Unknown"}</td><td>{[e.ip, e.device].filter(Boolean).join(", ")}</td></tr>))}</tbody></table></div>}
      {nextCursor && <a href={`/logins?${keep}&cursor=${nextCursor}`}>Older</a>}
    </>
  );
}
