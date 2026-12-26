import { FEATURES, ServiceView } from "@lms/shared";
import { get } from "../../../../lib/api";
import { showDate } from "../../../../lib/fields";
import { Form } from "../../../../lib/forms";
import { askTopsolves } from "../../../../lib/office";
import { Badge, Head } from "../../../../lib/frame";
import { Requests } from "../../../../lib/service";

const Message = ({ label }: { label: string }) => <label>{label}<textarea name="message" rows={3} required minLength={3} maxLength={1000} /><span className="soft">Please leave out names of students.</span></label>;

export default async function Page() {
  const v = await get(ServiceView, "/service");
  return (
    <>
      <Head title="Services" /><p>Topsolves switches these on and off. Your data is kept while a service is off.</p>
      <div className="features">{v.features.map((f) => (
        <section className="card" key={f.name}>
          <div className="between"><h2>{FEATURES[f.name].title}</h2><Badge tone={f.on ? "good" : "plain"}>{f.on ? "On" : "Off"}</Badge></div>
          <p className="soft">{FEATURES[f.name].about}{f.endsOn && ` Until ${showDate(f.endsOn)}.`}</p>
          {!f.on && (v.requests.some((r) => r.feature === f.name && r.state === "OPEN") ? <p className="notice">You have asked for this.</p>
            : <details><summary>Ask for this</summary><Form action={askTopsolves.bind(null, f.name)} button="Send"><Message label="Why do you need it?" /></Form></details>)}
        </section>))}
      </div>
      <div className="cols">
        <section className="card"><h2>Ask for something else</h2><Form key={v.requests.length} action={askTopsolves.bind(null, null)} button="Send to Topsolves"><Message label="What would help your school?" /></Form></section>
        <section className="card"><h2>Your requests</h2><Requests items={v.requests} /></section>
      </div>
    </>
  );
}
