import { Stack } from "expo-router";
import { config } from "../../lib/config";
import { useColours } from "../../lib/ui";

export default function Layout() {
  const c = useColours();
  return (
    <Stack screenOptions={{ headerStyle: { backgroundColor: c.card }, headerTintColor: c.ink }}>
      <Stack.Screen name="login" options={{ title: config.name }} /><Stack.Screen name="register" options={{ title: "New student" }} /><Stack.Screen name="forgot" options={{ title: "Forgot password" }} />
    </Stack>
  );
}
