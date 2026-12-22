import { AccountView } from "@lms/shared";
import { actOnAccount } from "../../../../lib/admin";
import { api, get } from "../../../../lib/api";
import { Form } from "../../../../lib/forms";

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const id = ((await searchParams).id ?? "").trim(), path = `/admin/account?id=${encodeURIComponent(id)}`, found = await api(AccountView, path);
  if (!found.ok && found.status !== 401) return <><h1>Account</h1><p className="error">No account with this number in this school.</p></>;
  const a = found.ok ? found.data : await get(AccountView, path);
  return (
    <>
      <h1>Account {a.id.slice(-8)}</h1>
      <section className="card"><ul className="plain"><li>Number: <code>{a.id}</code></li><li>Role: {a.role.toLowerCase()}</li><li>Status: <strong>{a.status.toLowerCase()}</strong></li><li>{a.openLogins > 0 ? "Logged in now" : "Not logged in"}</li>
        {a.person ? <li>{a.person.name}, {a.person.email}, {a.person.phone}</li> : <li>Name and contact details are hidden. The owner can allow them for a short time.</li>}</ul><a href={`/logins?accountId=${a.id}`}>Logins of this account</a></section>
      <section className="card"><h2>Act</h2>
        <Form action={actOnAccount.bind(null, a.id)} button="Do it">
          <label>What<select name="action">{a.status === "LOCKED" ? <option value="UNLOCK">Unlock</option> : <><option value="END_LOGINS">End all logins</option><option value="FORCE_RESET">Ask for a new password by email</option><option value="LOCK">Lock the account</option></>}</select></label>
          <label>Reason<input name="reason" required minLength={3} maxLength={300} /></label>
        </Form></section>
    </>
  );
}
