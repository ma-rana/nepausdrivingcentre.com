import { Tabs } from "expo-router/js-tabs";
import { tabIcon, useTabLook } from "../../lib/ui";

export default function Layout() {
  return (
    <Tabs screenOptions={useTabLook()}>
      <Tabs.Screen name="calendar" options={{ title: "Calendar", tabBarIcon: tabIcon("calendar") }} />
      <Tabs.Screen name="students" options={{ title: "Students", tabBarIcon: tabIcon("people") }} />
      <Tabs.Screen name="hours" options={{ title: "Hours", tabBarIcon: tabIcon("time") }} />
      <Tabs.Screen name="account" options={{ title: "Account", tabBarIcon: tabIcon("person") }} />
    </Tabs>
  );
}
