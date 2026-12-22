import { SupportView } from "@lms/shared";
import { get } from "../../../../lib/api";
import { Field, Select, showTime } from "../../../../lib/fields";
import { Form } from "../../../../lib/forms";
import { allowSupport, endSupport } from "../../../../lib/office";

export default async function Page() {
  const { admins, access } = await get(SupportView, "/support");
  return (
    <>
      <h1>Help from an admin</h1>
      <p>An admin looks after the safety of your system: logins, locked accounts and the list of changes. They see numbers instead of names. If they need to see who somebody is, you can allow it here for a short time. Each look is recorded under <a href="/activity">Activity</a>.</p>
      {access.map((s) => <section className="card" key={s.id}><p><strong>{admins.find((a) => a.id === s.adminId)?.email ?? "An admin"}</strong> may see names until {showTime(s.endsAt, "Australia/Perth")} (Perth). Reason: {s.reason}</p><Form action={endSupport.bind(null, s.id)} button="Stop now" quiet /></section>)}
      <section className="card"><h2>Allow an admin to see names</h2>{admins.length === 0 ? <p>This school has no admin yet.</p> : (
        <Form key={access.length} action={allowSupport} button="Allow">
          <Select label="Admin" name="adminId">{admins.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}</Select>
          <Select label="For" name="hours"><option value="1">1 hour</option><option value="4">4 hours</option><option value="24">1 day</option><option value="72">3 days</option></Select><Field label="Reason" name="reason" max={300} />
        </Form>)}</section>
    </>
  );
}
