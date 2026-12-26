import { router } from "expo-router";
import { MessagesCard } from "../../lib/notifications";
import { useMe, useSession } from "../../lib/session";
import { Card, Links, Screen, T, useAction } from "../../lib/ui";

export default function AccountScreen() {
  const me = useMe(), { logout } = useSession(), { run, problem } = useAction();
  return (
    <Screen>
      <Card title={me.name}><T>{me.email}</T><T kind="soft">{me.school.name}</T></Card>
      <Card><T kind="soft">To close your account or correct your details, ask the school.</T></Card>
      {problem}
      <MessagesCard />
      <Links items={[{ icon: "book-outline", label: "Check lesson cards", onPress: () => router.push("/check-cards") }, { icon: "log-out-outline", label: "Log out", onPress: () => logout() }, { icon: "phone-portrait-outline", label: "Log out on all phones", onPress: () => run(() => logout(true)) }]} />
    </Screen>
  );
}
