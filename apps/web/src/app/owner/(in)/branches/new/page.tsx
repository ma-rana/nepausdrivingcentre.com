import { BranchList } from "@lms/shared";
import { get } from "../../../../../lib/api";
import { BranchFields, Select } from "../../../../../lib/fields";
import { Form } from "../../../../../lib/forms";
import { addBranch } from "../../../../../lib/office";

export default async function Page() {
  const { items } = await get(BranchList, "/branches");
  return (
    <div className="card"><h1>Add a branch</h1>
      <Form action={addBranch} button="Add branch">
        <Select label="State (sets the time zone)" name="state"><option value="WA">Western Australia</option><option value="VIC">Victoria</option></Select>
        <BranchFields />
        <Select label="Copy settings from" name="copyFrom"><option value="">Nothing</option>{items.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
      </Form>
    </div>
  );
}
