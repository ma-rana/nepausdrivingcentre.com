import { Tabs } from "expo-router/js-tabs";
import { useColours } from "../../lib/ui";

export default function Layout() {
  const c = useColours();
  return (
    <Tabs screenOptions={{
      headerStyle: { backgroundColor: c.card }, headerTintColor: c.ink, sceneStyle: { backgroundColor: c.page }, tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line },
      tabBarActiveTintColor: c.main, tabBarInactiveTintColor: c.soft, tabBarIconStyle: { display: "none" }, tabBarLabelPosition: "beside-icon", tabBarLabelStyle: { fontSize: 15, fontWeight: "600" },
    }}>
      <Tabs.Screen name="calendar" options={{ title: "Calendar" }} />
      <Tabs.Screen name="students" options={{ title: "Students" }} />
      <Tabs.Screen name="hours" options={{ title: "Hours" }} />
      <Tabs.Screen name="account" options={{ title: "Account" }} />
    </Tabs>
  );
}
