import { BranchList, SettingsView, type SettingName, type Settings } from "@lms/shared";
import { get, me } from "../../../../lib/api";
import { Form } from "../../../../lib/forms";
import { saveSettings } from "../../../../lib/office";

type Item = [name: SettingName, label: string, hint?: string];
const GROUPS: [title: string, items: Item[]][] = [
  ["Lessons", [
    ["lessonMinutes", "Length of a lesson (minutes)", "Lessons that are booked keep their length"], ["travelGapMinutes", "Travel time between lessons (minutes)"],
    ["slotStepMinutes", "Show a start time every (minutes)"], ["minNoticeHours", "Book at least this many hours ahead"], ["maxAheadDays", "Book at most this many days ahead"],
  ]],
  ["Limits", [
    ["lessonsPerDay", "Lessons a day for one instructor"], ["upcomingPerStudent", "Lessons a student can have booked at once"], ["studentsPerInstructor", "Active students for one instructor"],
  ]],
  ["Changes and cancellations", [
    ["freeHours", "Free until this many hours before"], ["freeLateChanges", "Free late changes for each student"], ["lateChoice", "A late change after that"],
    ["lateFeeCents", "Late fee (A$)", "Only when a late change costs a fee"], ["noShowMinutes", "Wait this many minutes before “did not come”"],
  ]],
  ["Booking approval", [["approveBookings", "The school confirms each lesson a student books"], ["approvalHours", "If nobody answers, free the time after (hours)"]]],
  ["Reminders", [["firstReminderHours", "First reminder (hours before)", "0 turns it off"], ["lastReminderHours", "Last reminder (hours before)", "0 turns it off"]]],
];
const LATE = { USE_SESSION: "Uses the session", CHARGE_FEE: "Costs a late fee", NOTHING: "Is free" };

function Input({ name, value }: { name: SettingName; value: Settings[SettingName] }) {
  if (name === "lateChoice") return <select name={name} defaultValue={String(value)}>{Object.entries(LATE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>;
  if (typeof value === "boolean") return <select name={name} defaultValue={value ? "yes" : "no"}><option value="no">No</option><option value="yes">Yes</option></select>;
  if (name === "lateFeeCents") return <input name={name} inputMode="decimal" defaultValue={value === null ? "" : (Number(value) / 100).toFixed(2)} />;
  return <input name={name} type="number" min={0} required defaultValue={String(value)} />;
}

export default async function Page({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const [{ items }, { off }] = await Promise.all([get(BranchList, "/branches"), me()]);
  const asked = (await searchParams).branch, branch = items.find((b) => b.id === asked);
  const { values, own } = await get(SettingsView, `/settings${branch ? `?branchId=${branch.id}` : ""}`);
  return (
    <>
      <h1>Settings</h1>
      <nav className="tabs" aria-label="Where the settings count">
        <a href="/settings" aria-current={branch ? undefined : "page"}>Whole school</a>
        {items.filter((b) => b.status === "ACTIVE").map((b) => <a key={b.id} href={`/settings?branch=${b.id}`} aria-current={b === branch ? "page" : undefined}>Only {b.name}</a>)}
      </nav>
      <p>{branch ? `These count for ${branch.name} only. A value you do not tick follows the whole school.` : "These count for every branch that has no value of its own."} Lessons that are already booked keep the cancellation rules they were booked with.</p>
      {off.includes("LATE_FEE") && <p className="notice">Late fees are not part of your plan now, so a late change uses the session. Ask for them in the service portal.</p>}
      {off.includes("BOOKING_APPROVAL") && <p className="notice">Booking approval is not part of your plan now, so lessons are booked at once.</p>}
      {/* A new key after each save shows the saved values, not the old ones. */}
      <Form key={`${branch?.id}:${JSON.stringify(values)}:${own.join()}`} action={saveSettings.bind(null, branch?.id ?? null)} button="Save settings">
        {GROUPS.map(([title, list]) => (
          <section className="card" key={title}><h2>{title}</h2><div className="grid">{list.map(([name, label, hint]) => (
            <div key={name}>
              <label>{label}<Input name={name} value={values[name]} />{hint && <span className="soft">{hint}</span>}</label>
              {branch && <label className="soft"><input type="checkbox" name={`own-${name}`} defaultChecked={own.includes(name)} />Own value for {branch.name}</label>}
            </div>
          ))}</div></section>
        ))}
      </Form>
    </>
  );
}
