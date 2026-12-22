import { MuteView, Ok } from "@lms/shared";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Platform } from "react-native";
import { connectPhone, pushPossible } from "./push";
import { api, get } from "./api";
import { Button, Card, Choice, T, useAction, useLoad } from "./ui";

/** Connects the phone after login, and opens the lesson when a message is tapped. */
export function PhoneMessages() {
  useEffect(() => {
    void connectPhone(false);
    if (Platform.OS === "web") return;
    const show = (r: Notifications.NotificationResponse | null) => {
      const id = r?.notification.request.content.data?.bookingId;
      if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) return;
      Notifications.clearLastNotificationResponse(); // open it once
      router.push(`/lesson/${id}`);
    };
    show(Notifications.getLastNotificationResponse()); // the tap that started the app
    const listener = Notifications.addNotificationResponseReceivedListener(show);
    return () => listener.remove();
  }, []);
  return null;
}

/** Only announcements can be turned off. Messages about a person's own lessons always come. */
function Announcements() {
  const { data, again } = useLoad(() => get(MuteView, "/me/messages"), []), { run, problem } = useAction();
  if (!data) return null;
  return <>{problem}<Choice label="Announcements from the school" value={data.announcements ? "ON" : "OFF"} options={[{ value: "ON", label: "On" }, { value: "OFF", label: "Off" }]}
    onChange={(v) => void run(async () => { await api(Ok, "PUT", "/me/messages", { announcements: v === "ON" }); await again(); })} /></>;
}
export function MessagesCard({ student }: { student?: boolean }) {
  const [off, setOff] = useState(false);
  return (
    <Card title="Messages">
      <Button quiet label="See my messages" onPress={() => router.push("/messages")} />
      {pushPossible && <Button quiet label="Turn on phone messages" onPress={async () => setOff((await connectPhone(true)) === "OFF")} />}
      {off && <><T>They are off in your phone's settings.</T><Button quiet label="Open settings" onPress={() => Linking.openSettings()} /></>}
      {student && <Announcements />}
    </Card>
  );
}
