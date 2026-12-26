import { FEATURES } from "@lms/shared";
import { Field, showDate } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import { Badge, Head } from "../../../../../lib/frame";
import { team } from "../../../../../lib/team-view";
import { switchFeature } from "../../../../../lib/team";

export default async function Page() {
  const { features } = await team();
  return (
    <>
      <Head title="Services" /><p>Off hides a service from the school at once and keeps its data. The owners get a message.</p>
      <div className="features">{features.map((f) => (
        <section className="card" key={f.name}>
          <div className="between"><h2>{FEATURES[f.name].title}</h2><Badge tone={f.on ? "good" : "plain"}>{f.on ? "On" : "Off"}</Badge></div>
          <p className="soft">{FEATURES[f.name].about}{f.endsOn && ` Until ${showDate(f.endsOn)}.`}</p>
          {f.on ? <Form key="on" action={switchFeature.bind(null, f.name, false)} button="Switch off" quiet />
            : <Form key="off" action={switchFeature.bind(null, f.name, true)} button="Switch on"><Field label="Last day" name="endsOn" type="date" optional /></Form>}
        </section>))}
      </div>
    </>
  );
}
