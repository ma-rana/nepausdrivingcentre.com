import { Form } from "../../../../lib/forms";
import { Welcome } from "../../../../lib/welcome";
import { teamLogin } from "../../../../lib/team";

export default function Page() {
  return (
    <Welcome look="svc" brand="Topsolves" text="Services, plans and help for the schools we look after."><h1>Team login</h1><p className="soft">For Topsolves only. School owners <a href="/login">log in here</a>.</p>
      <Form action={teamLogin} button="Log in">
        <label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      </Form></Welcome>
  );
}
