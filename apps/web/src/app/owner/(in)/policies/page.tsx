import { BranchList, POLICY_NAME, PolicyList, PolicyType } from "@lms/shared";
import { get } from "../../../../lib/api";
import { Select, showDate } from "../../../../lib/fields";
import { Form } from "../../../../lib/forms";
import { publishPolicy } from "../../../../lib/office";

export default async function Page() {
  const [{ items }, branches] = await Promise.all([get(PolicyList, "/policies"), get(BranchList, "/branches")]);
  const where = (id: string | null) => (id ? branches.items.find((b) => b.id === id)?.name ?? "" : "All branches");
  return (
    <>
      <h1>Policies</h1>
      <p>Students must accept the newest version in the app before they can book. A published text cannot be changed: publish a new version instead, and students are asked again.</p>
      <p className="notice">Ask a lawyer to check your terms and privacy text before real students accept them.</p>
      {items.length === 0 && <section className="card"><p>Nothing is published yet, so students can book without accepting anything.</p></section>}
      {items.map((p) => (
        <details className="card" key={p.id}>
          <summary>{POLICY_NAME[p.type]}, version {p.version}{!p.current && " (old)"}: {where(p.branchId)}</summary>
          <p className="soft">Published {showDate(p.publishedAt.slice(0, 10))}. Accepted by {p.accepted}.</p>
          <div className="pre">{p.body}</div>
        </details>
      ))}
      <section className="card"><h2>Publish a policy</h2>
        <Form key={items.length} action={publishPolicy} button="Publish this version">
          <div className="grid">
            <Select label="Policy" name="type">{PolicyType.options.map((t) => <option key={t} value={t}>{POLICY_NAME[t]}</option>)}</Select>
            <Select label="For" name="branchId"><option value="">All branches</option>{branches.items.filter((b) => b.status === "ACTIVE").map((b) => <option key={b.id} value={b.id}>Only {b.name}</option>)}</Select>
          </div>
          <label>Text<textarea name="body" rows={12} required minLength={20} maxLength={50_000} /></label>
          <label><input type="checkbox" name="sure" required />I have read it. Students will be asked to accept it.</label>
        </Form>
      </section>
    </>
  );
}
