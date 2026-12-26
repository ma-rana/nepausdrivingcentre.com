"use client";
import { useActionState } from "react";
import { Form } from "./forms";
import { Badge, Person } from "./frame";
import { findPerson, helpPerson } from "./team";

const ROLE: Record<string, string> = { OWNER: "Owner", INSTRUCTOR: "Instructor", STUDENT: "Student" };
export function FindPerson() {
  const [s, action, busy] = useActionState(findPerson, {}), p = s.person;
  return (
    <>
      <form action={action}>{s.error && <p className="error" role="alert">{s.error}</p>}<label>Their email<input name="email" type="email" required autoComplete="off" defaultValue={s.email} key={s.email} /><span className="soft">The exact address. Each look is recorded.</span></label><button disabled={busy}>{busy ? "Please wait…" : "Find"}</button></form>
      {p === null && <p className="notice" role="status">Nobody in this school has this email.</p>}
      {p && <div className="found" role="status"><div className="between"><Person name={p.name}><strong>{p.name}</strong><br /><span className="soft">{ROLE[p.role] ?? p.role}, {p.openLogins ? "logged in now" : "not logged in"}</span></Person><Badge tone={p.status === "ACTIVE" ? "good" : "bad"}>{p.status === "ACTIVE" ? "Active" : p.status === "LOCKED" ? "Locked" : p.status.toLowerCase()}</Badge></div>
        <Form key={p.id + p.status + p.twoStep + p.openLogins} action={helpPerson.bind(null, p.id)} button="Do it" done="Done. The person and the owners get a message where needed.">
          <label>What<select name="action">{p.status === "LOCKED" ? <option value="UNLOCK">Unlock the account</option> : <><option value="RESET_PASSWORD">Ask for a new password by email</option>{p.twoStep && <option value="RESET_TWO_STEP">Reset two-step login and password</option>}<option value="END_LOGINS">End all logins</option></>}</select></label>
          <label>Reason (the owners see it)<input name="reason" required minLength={3} maxLength={300} /></label>
        </Form></div>}
    </>
  );
}
