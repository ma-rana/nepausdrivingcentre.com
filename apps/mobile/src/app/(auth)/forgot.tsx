import { Ok } from "@lms/shared";
import { useState } from "react";
import { open } from "../../lib/api";
import { config } from "../../lib/config";
import { Button, Card, Input, Screen, T, useAction } from "../../lib/ui";

export default function Forgot() {
  const { run, problem } = useAction(), [email, setEmail] = useState(""), [done, setDone] = useState(false);
  return (
    <Screen><Card>
      {done ? <T>If this email has an account, a link is on its way. It works for 1 hour.</T> : (
        <>
          <Input label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          {problem}
          <Button label="Send me a link" disabled={!email} onPress={() => run(async () => { await open(Ok, "POST", "/auth/forgot-password", { school: config.school, email }); setDone(true); })} />
        </>
      )}
    </Card></Screen>
  );
}
