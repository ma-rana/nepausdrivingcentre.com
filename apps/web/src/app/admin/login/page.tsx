import { adminLogin } from "../../../lib/admin";
import { Form } from "../../../lib/forms";

export default function Page() {
  return (
    <main className="narrow"><div className="card"><h1>Security portal</h1><p className="soft">For admins only. Owners use the owner portal.</p>
      <Form action={adminLogin} button="Log in">
        <label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      </Form></div></main>
  );
}
