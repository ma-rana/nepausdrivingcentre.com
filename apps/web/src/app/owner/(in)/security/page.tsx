import { TwoStepStatus } from "@lms/shared";
import { forgetDevices, logoutAll, renewBackupCodes } from "../../../../lib/actions";
import { get } from "../../../../lib/api";
import { Form } from "../../../../lib/forms";
import { NewPhone, RenewBackupCodes } from "../../../../lib/two-step";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { timeZone: "Australia/Perth", dateStyle: "medium" });
export default async function Page() {
  const { onSince, backupCodesLeft: left, devices } = await get(TwoStepStatus, "/auth/my-two-step");
  return (
    <>
      <h1>Login security</h1>
      <div className="cols">
        <section className="card"><h2>Authenticator app</h2><p className="good">On since {day(onSince)}</p>
          <details><summary>Move to a new phone</summary><NewPhone /></details></section>
        <section className="card"><h2>Backup codes</h2><p className={left < 3 ? "error" : undefined}>{left} of 10 left{left < 3 && ". Make new ones now."}</p>
          <details><summary>Make new backup codes</summary><RenewBackupCodes action={renewBackupCodes} /></details></section>
        <section className="card"><h2>Trusted computers</h2>
          {devices.length === 0 ? <p>None. Every login asks for a code.</p> : <><ul className="plain">{devices.map((d) => <li key={d.since}><strong>{d.device ?? "Computer"}</strong><br /><span className="soft">Since {day(d.since)}, until {day(d.until)}</span></li>)}</ul>
            <Form action={forgetDevices} button="Ask for a code on all of them again" quiet done="Done. Every login asks for a code again." /></>}</section>
        <section className="card"><h2>Something looks wrong?</h2><p>This ends every login and forgets every trusted computer, this one too.</p>
          <form action={logoutAll}><button className="quiet">Log out everywhere</button></form></section>
      </div>
    </>
  );
}
