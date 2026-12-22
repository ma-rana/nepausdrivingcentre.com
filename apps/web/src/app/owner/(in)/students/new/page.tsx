import { BranchList } from "@lms/shared";
import { get } from "../../../../../lib/api";
import { Field, Select, StudentFields } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import { addStudent } from "../../../../../lib/office";

export default async function Page() {
  const branches = (await get(BranchList, "/branches")).items.filter((b) => b.status === "ACTIVE");
  return (
    <div className="card"><h1>Add a student</h1>
      <p className="soft">They get an email to choose their password.</p>
      <Form action={addStudent} button="Add student">
        <div className="grid">
          <Field label="Email" name="email" type="email" />
          <Select label="Branch" name="branchId">{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
        </div>
        <StudentFields />
      </Form>
    </div>
  );
}
