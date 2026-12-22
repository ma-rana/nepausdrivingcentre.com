import { MyPolicies, Ok, POLICY_NAME } from "@lms/shared";
import { router } from "expo-router";
import { api, get } from "../lib/api";
import { Button, Card, Loading, Screen, T, useAction, useLoad } from "../lib/ui";

export default function Policies() {
  const { run, problem } = useAction();
  const { data, error, again } = useLoad(() => get(MyPolicies, "/me/policies"), []);
  if (!data) return <Loading error={error} again={again} />;
  const open = data.items.filter((p) => !p.accepted);
  return (
    <Screen refresh={again}>
      {data.items.length === 0 && <Card><T>The school has not published any policies yet.</T></Card>}
      {data.items.map((p) => <Card key={p.id} title={POLICY_NAME[p.type]}><T kind="soft">Version {p.version}{p.accepted ? ", accepted" : ""}</T><T>{p.body}</T></Card>)}
      {problem}
      {open.length > 0 && <Button label="I have read and accept these" onPress={() => run(async () => {
        await api(Ok, "POST", "/me/policy-acceptances", { ids: open.map((p) => p.id) }).catch(async (e) => { await again(); throw e; }); // a newer version is shown
        router.dismissTo("/");
      })} />}
    </Screen>
  );
}
