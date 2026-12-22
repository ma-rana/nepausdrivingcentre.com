import { adminCode } from "../../../../lib/admin";
import { Form } from "../../../../lib/forms";

export default function Page() {
  return (
    <main className="narrow"><div className="card"><h1>Enter your code</h1><p className="soft">Open your authenticator app. Lost your phone? Ask Top Solves for a new login.</p>
      <Form action={adminCode} button="Continue"><label>Code<input name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required maxLength={7} /></label></Form><p><a href="/login">Start again</a></p></div></main>
  );
}
