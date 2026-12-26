import { Created, Ok, StudentDetail } from "@lms/shared";
import { router } from "expo-router";
import { useState } from "react";
import { api, get } from "../../lib/api";
import { MessagesCard } from "../../lib/notifications";
import { useMe, useSession } from "../../lib/session";
import { Button, Card, Input, Links, Loading, Screen, T, useAction, useLoad } from "../../lib/ui";

const EMPTY = { label: "Home", street: "", suburb: "", postcode: "" };
export default function Profile() {
  const me = useMe(), { logout } = useSession(), { run, problem } = useAction(), [f, setF] = useState(EMPTY);
  const { data, error, again } = useLoad(() => get(StudentDetail, `/students/${me.recordId}`), [me.recordId]);
  if (!data) return <Loading error={error} again={again} />;
  const set = (name: keyof typeof f) => (text: string) => setF({ ...f, [name]: text });
  return (
    <Screen refresh={again}>
      <Card title={data.name}><T>{data.email}</T><T>{data.phone}</T><T kind="soft">{data.branch.name}, {data.transmission.toLowerCase()}</T><T kind="soft">To change these, call the school.</T></Card>
      <Card title="Pick-up addresses">
        {data.addresses.map((a) => (
          <Card key={a.id}><T kind="strong">{a.label}</T><T>{a.street}, {a.suburb} {a.postcode}</T>
            <Button quiet label={`Remove ${a.label}`} onPress={() => run(async () => { await api(Ok, "DELETE", `/students/${me.recordId}/addresses/${a.id}`); await again(); })} /></Card>
        ))}
        <Input label="Name of the address" value={f.label} onChangeText={set("label")} maxLength={40} hint="Such as Home or School" />
        <Input label="Street" value={f.street} onChangeText={set("street")} autoComplete="street-address" maxLength={120} />
        <Input label="Suburb" value={f.suburb} onChangeText={set("suburb")} maxLength={80} />
        <Input label="Postcode" value={f.postcode} onChangeText={set("postcode")} keyboardType="number-pad" maxLength={4} />
        {problem}
        <Button label="Add address" disabled={!f.label || !f.street || !f.suburb || !f.postcode}
          onPress={() => run(async () => { await api(Created, "POST", `/students/${me.recordId}/addresses`, f); setF(EMPTY); await again(); })} />
      </Card>
      <MessagesCard student />
      <Links items={[{ icon: "document-text-outline", label: "School policies", onPress: () => router.push("/policies") }, { icon: "log-out-outline", label: "Log out", onPress: () => logout() }, { icon: "phone-portrait-outline", label: "Log out on all phones", onPress: () => run(() => logout(true)) }, { icon: "trash-outline", label: "Delete my account", bad: true, onPress: () => router.push("/delete-account") }]} />
    </Screen>
  );
}
