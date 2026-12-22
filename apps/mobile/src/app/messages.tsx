import { NotificationList, Ok } from "@lms/shared";
import { router } from "expo-router";
import { api, get } from "../lib/api";
import { Button, Card, Loading, Screen, T, useLoad } from "../lib/ui";

export default function Messages() {
  const { data, error, again } = useLoad(async () => {
    const list = await get(NotificationList, "/me/notifications");
    if (list.items.some((n) => !n.read)) void api(Ok, "POST", "/me/notifications/read", {}).catch(() => {});
    return list.items;
  }, []);
  if (!data) return <Loading error={error} again={again} />;
  return (
    <Screen refresh={again}>
      {error && <T kind="bad">{error}</T>}
      {data.length === 0 && <Card><T>No messages yet.</T></Card>}
      {data.map((n) => (
        <Card key={n.id}>
          <T kind={n.read ? "text" : "strong"}>{n.title}</T><T kind="soft">{n.body}</T>
          {n.bookingId && <Button quiet label="Open the lesson" onPress={() => router.push(`/lesson/${n.bookingId}`)} />}
        </Card>
      ))}
    </Screen>
  );
}
