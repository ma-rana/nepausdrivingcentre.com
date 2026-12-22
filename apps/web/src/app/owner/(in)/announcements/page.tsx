import { randomUUID } from "node:crypto";
import { AnnouncementList, BranchList } from "@lms/shared";
import { get } from "../../../../lib/api";
import { Field, Select, showTime } from "../../../../lib/fields";
import { Form } from "../../../../lib/forms";
import { announce } from "../../../../lib/office";

export default async function Page() {
  const [{ items }, { items: branches }] = await Promise.all([get(AnnouncementList, "/announcements"), get(BranchList, "/branches")]);
  return (
    <>
      <h1>Announcements</h1>
      <section className="card"><h2>New message</h2>
        <p>It goes to the app and by email, at once. It cannot be taken back. It may show on a locked phone, so write no names.</p>
        <Form key={items.length} action={announce} button="Send now">
          <input type="hidden" name="id" value={randomUUID()} readOnly />
          <Select label="To" name="branchId"><option value="">All students</option>{branches.filter((b) => b.status === "ACTIVE").map((b) => <option key={b.id} value={b.id}>Students of {b.name}</option>)}</Select>
          <Field label="Title" name="title" max={80} /><label>Message<textarea name="body" rows={5} required maxLength={1000} /></label>
        </Form></section>
      <section className="card"><h2>Sent</h2>{items.length === 0 ? <p>None yet.</p> : <ul className="plain">{items.map((a) => (
        <li key={a.id}><strong>{a.title}</strong><p className="pre">{a.body}</p><span className="soft">{showTime(a.at, "Australia/Perth")} (Perth), to {a.people} {a.people === 1 ? "student" : "students"}</span></li>))}</ul>}</section>
    </>
  );
}
