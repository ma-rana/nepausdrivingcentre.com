import { MessagesCard } from "../../lib/notifications";
import { useMe, useSession } from "../../lib/session";
import { Button, Card, Screen, T, useAction } from "../../lib/ui";

export default function AccountScreen() {
  const me = useMe(), { logout } = useSession(), { run, problem } = useAction();
  return (
    <Screen>
      <Card title={me.name}><T>{me.email}</T><T kind="soft">{me.school.name}</T></Card>
      <Card><T kind="soft">To close your account or correct your details, ask the school.</T></Card>
      {problem}
      <MessagesCard />
      <Button quiet label="Log out" onPress={() => logout()} />
      <Button quiet label="Log out on all phones" onPress={() => run(() => logout(true))} />
    </Screen>
  );
}
