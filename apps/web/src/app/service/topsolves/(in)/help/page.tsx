import { Field, showTime } from "../../../../../lib/fields";
import { FindPerson } from "../../../../../lib/find-person";
import { Form } from "../../../../../lib/forms";
import { Badge, Head } from "../../../../../lib/frame";
import { HelpRules } from "../../../../../lib/service";
import { startHelp, stopHelp } from "../../../../../lib/team";
import { team } from "../../../../../lib/team-view";

export default async function Page() {
  const { help } = await team();
  return (
    <>
      <Head title="Emergency help" about="Get people back into their account"><Badge tone={help ? "warn" : "plain"}>{help ? "On" : "Off"}</Badge></Head>
      {help && <section className="card"><div className="between"><p>On until <strong>{showTime(help.until, "Australia/Perth")}</strong> (Perth). {help.by === "OWNER" ? "The owner allowed it" : "Started by Topsolves"}: {help.reason}</p><Form action={stopHelp} button="Stop" quiet /></div></section>}
      <div className="cols">
        {help ? <section className="card"><h2>Find a person</h2><FindPerson /></section>
          : <section className="card"><h2>Start emergency help</h2><p>Ask the owner to allow it first. Start it yourself only when no owner can be reached. That works once in 24 hours.</p><Form action={startHelp} button="Start for one hour"><Field label="Reason (the owners see it at once)" name="reason" max={300} /></Form></section>}
        <HelpRules />
      </div>
    </>
  );
}
