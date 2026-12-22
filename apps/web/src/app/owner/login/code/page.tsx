import { enterCode } from "../../../../lib/actions";
import { Form } from "../../../../lib/forms";

export default function Page() {
  return (
    <main className="narrow"><div className="card">
      <h1>Enter your code</h1>
      <p className="soft">Open your authenticator app. Lost your phone? Use one of your backup codes.</p>
      <Form action={enterCode} button="Continue">
        <label>Code<input name="code" autoComplete="one-time-code" autoFocus required maxLength={11} /></label>
      </Form>
      <p><a href="/login">Start again</a></p>
    </div></main>
  );
}
