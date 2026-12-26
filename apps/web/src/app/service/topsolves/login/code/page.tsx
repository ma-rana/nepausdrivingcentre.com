import { Form } from "../../../../../lib/forms";
import { teamCode } from "../../../../../lib/team";

export default function Page() {
  return (
    <main className="narrow"><div className="card"><h1>Enter your code</h1><p className="soft">Open your authenticator app.</p>
      <Form action={teamCode} button="Continue"><label>Code<input name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required maxLength={7} /></label></Form><p><a href="/topsolves/login">Start again</a></p></div></main>
  );
}
