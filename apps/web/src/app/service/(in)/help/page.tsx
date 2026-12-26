import { ServiceView } from "@lms/shared";
import { get } from "../../../../lib/api";
import { Field, showTime } from "../../../../lib/fields";
import { Form } from "../../../../lib/forms";
import { Badge, Head } from "../../../../lib/frame";
import { allowHelp, stopHelp } from "../../../../lib/office";
import { HelpRules } from "../../../../lib/service";

export default async function Page() {
  const { help } = await get(ServiceView, "/service");
  return (
    <>
      <Head title="Emergency help" about="For when somebody cannot get into their account"><Badge tone={help ? "warn" : "plain"}>{help ? "On" : "Off"}</Badge></Head>
      <div className="cols">
        {help ? <section className="card"><h2>Help is on until {showTime(help.until, "Australia/Perth")} (Perth)</h2><p>{help.by === "OWNER" ? "You allowed it." : "Topsolves started it, because no owner could be reached."} Reason: {help.reason}</p>
          <Form action={stopHelp} button="Stop it now" /><p className="soft">After you stop it, Topsolves needs your permission for the next 24 hours.</p></section>
          : <section className="card"><h2>Allow Topsolves to help</h2><p>It lasts one hour, and you can stop it at any time.</p><Form action={allowHelp} button="Allow for one hour"><Field label="What is wrong?" name="reason" max={300} hint="Such as: our instructor lost their phone and cannot log in" /></Form></section>}
        <HelpRules />
      </div>
    </>
  );
}
