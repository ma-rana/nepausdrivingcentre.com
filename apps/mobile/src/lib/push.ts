// Messages to this phone. The question is asked after the first booking or from the profile, never at the start.
import { Ok } from "@lms/shared";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { api } from "./api";

const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
/** The browser and a build without an Expo project cannot get messages. Email still arrives. */
export const pushPossible = Platform.OS !== "web" && !!projectId;
let token: string | undefined;
export const phoneToken = () => token;

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

/** Gives the server this phone's address. `ask`: show the phone's question if it was not answered yet. */
export async function connectPhone(ask: boolean): Promise<"ON" | "OFF"> {
  if (!pushPossible) return "OFF";
  try {
    // Android shows its question only once a channel exists.
    if (Platform.OS === "android") await Notifications.setNotificationChannelAsync("lessons", { name: "Lessons", importance: Notifications.AndroidImportance.HIGH });
    let allowed = await Notifications.getPermissionsAsync();
    if (!allowed.granted && ask && allowed.canAskAgain) allowed = await Notifications.requestPermissionsAsync();
    if (!allowed.granted) return "OFF";
    token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await api(Ok, "POST", "/me/push-tokens", { token });
    return "ON";
  } catch {
    return "OFF"; // a lesson never depends on this
  }
}
