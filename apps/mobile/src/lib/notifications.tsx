import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Platform } from "react-native";
import { connectPhone, pushPossible } from "./push";
import { Button, Card, T } from "./ui";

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

export function MessagesCard() {
  const [off, setOff] = useState(false);
  return (
    <Card title="Messages">
      <Button quiet label="See my messages" onPress={() => router.push("/messages")} />
      {pushPossible && <Button quiet label="Turn on phone messages" onPress={async () => setOff((await connectPhone(true)) === "OFF")} />}
      {off && <><T>They are off in your phone's settings.</T><Button quiet label="Open settings" onPress={() => Linking.openSettings()} /></>}
    </Card>
  );
}
