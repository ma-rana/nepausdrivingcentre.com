import { Ok, PublicSchool } from "@lms/shared";
import { useState } from "react";
import { open } from "../../lib/api";
import { config } from "../../lib/config";
import { Button, Card, Choice, Input, Loading, Screen, T, useAction, useLoad } from "../../lib/ui";

export default function Register() {
  const { run, problem } = useAction(), [done, setDone] = useState(false);
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "" });
  const [branchId, setBranch] = useState<string | null>(null), [transmission, setGearbox] = useState<"AUTOMATIC" | "MANUAL">("AUTOMATIC");
  const [key, value] = Object.entries(config.school)[0]!;
  const { data, error, again } = useLoad(() => open(PublicSchool, "GET", `/schools/public?${key}=${encodeURIComponent(value)}`), []);
  if (!data) return <Loading error={error} again={again} />;
  if (done) return <Screen><Card title="Check your email"><T>Open the link we sent to {f.email}. The school then checks your learner licence and approves you.</T></Card></Screen>;
  const set = (name: keyof typeof f) => (text: string) => setF({ ...f, [name]: text });
  const branch = branchId ?? (data.branches.length === 1 ? data.branches[0]!.id : null);
  return (
    <Screen>
      <Card title={data.name}>
        <Input label="Your name" value={f.name} onChangeText={set("name")} autoComplete="name" maxLength={100} />
        <Input label="Email" value={f.email} onChangeText={set("email")} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        <Input label="Phone" value={f.phone} onChangeText={set("phone")} keyboardType="phone-pad" autoComplete="tel" />
        <Input label="Password" value={f.password} onChangeText={set("password")} secureTextEntry autoComplete="new-password" textContentType="newPassword" hint="At least 10 characters. A few unrelated words work well." />
        <Choice label="Branch" value={branch} onChange={setBranch} options={data.branches.map((b) => ({ value: b.id, label: b.name }))} />
        <Choice label="Gearbox" value={transmission} onChange={setGearbox} options={[{ value: "AUTOMATIC", label: "Automatic" }, { value: "MANUAL", label: "Manual" }]} />
        {problem}
        <Button label="Register" disabled={!branch || !f.name || !f.email || !f.phone || !f.password}
          onPress={() => run(async () => { await open(Ok, "POST", "/auth/register", { ...f, school: config.school, branchId: branch, transmission }); setDone(true); })} />
      </Card>
    </Screen>
  );
}
