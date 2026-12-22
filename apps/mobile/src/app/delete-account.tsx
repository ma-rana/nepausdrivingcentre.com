import { DeletionPreview, Ok } from "@lms/shared";
import { useState } from "react";
import { api, get } from "../lib/api";
import { useSession } from "../lib/session";
import { hours } from "../lib/show";
import { Button, Card, Input, Loading, Screen, T, useAction, useLoad } from "../lib/ui";

export default function DeleteAccount() {
  const { logout } = useSession(), { run, problem } = useAction(), [password, setPassword] = useState("");
  const { data, error, again } = useLoad(() => get(DeletionPreview, "/me/deletion"), []);
  if (!data) return <Loading error={error} again={again} />;
  return (
    <Screen>
      <Card title="This cannot be undone">
        <T>Your name, email, phone, addresses and contacts are removed. The school keeps its payment and lesson records without your name. Only invoices keep it, because an issued invoice cannot be changed.</T>
        {data.lessons > 0 && <T kind="strong">{data.lessons === 1 ? "1 booked lesson is" : `${data.lessons} booked lessons are`} cancelled.</T>}
        {data.minutes > 0 && <T kind="strong">You have {hours(data.minutes)} of paid lesson time left. Ask the school about money back before you delete.</T>}
        <Input label="Your password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
        {problem}
        <Button label="Delete my account for good" disabled={!password} onPress={() => run(async () => { await api(Ok, "POST", "/me/deletion", { password }); await logout(); })} />
      </Card>
    </Screen>
  );
}
