import { resetPassword } from "../../../lib/actions";
import { Form, LinkToken } from "../../../lib/forms";

// Students and instructors also arrive here from their email, so the text fits everyone.
export default function Page() {
  return (
    <main className="narrow"><div className="card">
      <h1>Choose a password</h1>
      <Form action={resetPassword} button="Save password" done="Your password is saved. You can now log in.">
        <LinkToken />
        <label>New password<input name="password" type="password" autoComplete="new-password" minLength={10} required /></label>
        <label>Again<input name="again" type="password" autoComplete="new-password" minLength={10} required /></label>
        <p className="soft">At least 10 characters. A few unrelated words work well.</p>
      </Form>
    </div></main>
  );
}
