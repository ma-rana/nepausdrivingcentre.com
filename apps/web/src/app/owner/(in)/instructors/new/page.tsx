import { BranchList } from "@lms/shared";
import { get } from "../../../../../lib/api";
import { Field, InstructorFields, Select } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import { addInstructor } from "../../../../../lib/office";

export default async function Page() {
  const branches = (await get(BranchList, "/branches")).items.filter((b) => b.status === "ACTIVE");
  return (
    <div className="card"><h1>Add an instructor</h1>
      <p className="soft">They get an email to choose their password.</p>
      <Form action={addInstructor} button="Add instructor">
        <div className="grid">
          <Field label="Email" name="email" type="email" />
          <Select label="Branch" name="branchId">{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
        </div>
        <InstructorFields />
      </Form>
    </div>
  );
}
