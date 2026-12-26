import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { PhoneMessages } from "../lib/notifications";
import { SessionProvider, useSession } from "../lib/session";
import { Loading, useColours } from "../lib/ui";

function Screens() {
  const { state, start } = useSession(), c = useColours();
  if (state.at === "starting" || state.at === "problem") return <Loading error={state.at === "problem" ? state.message : null} again={start} />;
  const role = state.at === "in" ? state.me.role : null;
  // Where a person goes when a screen closes to them, such as after logging in or out.
  const home = role === null ? "(auth)" : role === "STUDENT" ? "(student)" : "(teacher)";
  return (
    <>
    {role !== null && <PhoneMessages />}
    <Stack screenOptions={{ headerStyle: { backgroundColor: c.card }, headerTintColor: c.ink, headerShadowVisible: false, contentStyle: { backgroundColor: c.page }, headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Protected guard={role === null} redirectTo={home}><Stack.Screen name="(auth)" options={{ headerShown: false }} /></Stack.Protected>
      <Stack.Protected guard={role === "STUDENT"} redirectTo={home}><Stack.Screen name="(student)" options={{ headerShown: false }} /><Stack.Screen name="payments" options={{ title: "Buy and payments" }} /></Stack.Protected>
      <Stack.Protected guard={role === "INSTRUCTOR"} redirectTo={home}>
        <Stack.Screen name="(teacher)" options={{ headerShown: false }} /><Stack.Screen name="student/[id]" options={{ title: "Student" }} /><Stack.Screen name="teach/[id]" options={{ title: "Teach the lesson" }} /><Stack.Screen name="check-cards" options={{ title: "Check lesson cards" }} />
      </Stack.Protected>
      <Stack.Protected guard={role !== null} redirectTo={home}>
        <Stack.Screen name="lesson/[id]" options={{ title: "Lesson" }} /><Stack.Screen name="cards" options={{ title: "Lesson cards" }} /><Stack.Screen name="card/[id]" options={{ title: "Lesson card" }} /><Stack.Screen name="progress/[id]" options={{ title: "Driving progress" }} /><Stack.Screen name="messages" options={{ title: "Messages" }} /><Stack.Screen name="delete-account" options={{ title: "Delete my account" }} /><Stack.Screen name="policies" options={{ title: "Policies" }} /><Stack.Screen name="lesson/move" options={{ title: "Move the lesson" }} />
      </Stack.Protected>
    </Stack>
    </>
  );
}
export default function Layout() {
  return <SafeAreaProvider><SessionProvider><StatusBar style="auto" /><Screens /></SessionProvider></SafeAreaProvider>;
}
