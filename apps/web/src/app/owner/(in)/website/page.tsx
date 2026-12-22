import { WebsiteView } from "@lms/shared";
import { get } from "../../../../lib/api";
import { Form } from "../../../../lib/forms";
import { saveWebsite, saveWebsiteTeam } from "../../../../lib/office";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export default async function Page() {
  const w = await get(WebsiteView, "/website");
  return (
    <>
      <h1>Website</h1>
      <section className="card"><h2>Addresses</h2><ul className="plain">
        <li>Public website: {w.ownDomain ?? "not connected yet"}</li><li>This portal: {w.portal}</li>{w.ownDomain && <li>Security portal, for admins only: admin.{w.ownDomain}</li>}</ul>
        <p className="soft">Prices come from <a href="/packages">Packages</a>, phone and address from <a href="/branches">Branches</a>, and the rules from <a href="/policies">Policies</a>. Top Solves connects a new address.</p></section>
      {w.branches.map((b) => (
        <section className="card" key={b.id}><h2>{b.name}</h2>
          <Form action={saveWebsite.bind(null, b.id)} button={`Save ${b.name}`}>
            <p>Opening hours. Leave a closed day empty.</p>
            {DAYS.map((d, n) => { const open = b.hours.find((h) => h.weekday === n + 1); return (
              <fieldset key={d}><legend>{d}</legend><div className="times"><input type="time" name={`open${n + 1}`} defaultValue={open?.open} aria-label={`${d} from`} /> to <input type="time" name={`close${n + 1}`} defaultValue={open?.close} aria-label={`${d} until`} /></div></fieldset>); })}
            <label>Areas you teach in, one on each line<textarea name="areas" rows={5} defaultValue={b.areas.join("\n")} /></label>
          </Form></section>
      ))}
      <section className="card"><h2>Team</h2>{w.team.length === 0 ? <p>No instructors yet.</p> : (
        <Form action={saveWebsiteTeam} button="Save team"><p>Show an instructor only if they gave permission. Their name, languages and introduction appear.</p>
          {w.team.map((i) => <label key={i.id}><input type="checkbox" name="team" value={i.id} defaultChecked={i.visible} />{i.name}</label>)}</Form>)}</section>
    </>
  );
}
