import { Redirect } from "expo-router";
import { useSession } from "../lib/session";

export default function Index() {
  const { state } = useSession();
  if (state.at !== "in") return <Redirect href="/login" />;
  return <Redirect href={state.me.role === "STUDENT" ? "/home" : "/calendar"} />;
}
