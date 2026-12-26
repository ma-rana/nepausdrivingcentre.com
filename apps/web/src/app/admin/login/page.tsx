import { adminLogin } from "../../../lib/admin";
import { Form } from "../../../lib/forms";
import { Welcome } from "../../../lib/welcome";

export default function Page() {
  return (
    <Welcome look="guard" brand="Security portal" text="Logins, locked accounts and every change, without any names."><h1>Security portal</h1><p className="soft">For admins only. Owners use the owner portal.</p>
      <Form action={adminLogin} button="Log in">
        <label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      </Form></Welcome>
  );
}
