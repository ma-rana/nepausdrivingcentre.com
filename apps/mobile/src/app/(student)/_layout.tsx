import { Tabs } from "expo-router/js-tabs";
import { tabIcon, useTabLook } from "../../lib/ui";

export default function Layout() {
  return (
    <Tabs screenOptions={useTabLook()}>
      <Tabs.Screen name="home" options={{ title: "Home", tabBarIcon: tabIcon("home") }} />
      <Tabs.Screen name="book" options={{ title: "Book", tabBarIcon: tabIcon("add-circle") }} />
      <Tabs.Screen name="lessons" options={{ title: "Lessons", tabBarIcon: tabIcon("calendar") }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: tabIcon("person") }} />
    </Tabs>
  );
}
