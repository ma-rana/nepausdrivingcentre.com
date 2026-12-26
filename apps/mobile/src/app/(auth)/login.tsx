import { LoginResponse, Ok } from "@lms/shared";
import { router } from "expo-router";
import { useState } from "react";
import { Platform, View } from "react-native";
import { open, Refused } from "../../lib/api";
import { config } from "../../lib/config";
import { useSession } from "../../lib/session";
import { Button, Card, Icon, Input, Screen, T, useAction, useColours } from "../../lib/ui";

export default function Login() {
  const c = useColours(), { login } = useSession(), { run, problem } = useAction();
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [unconfirmed, setUnconfirmed] = useState(false), [sent, setSent] = useState(false);
  const go = () => run(async () => {
    setUnconfirmed(false);
    try {
      const r = await open(LoginResponse, "POST", "/auth/login", { school: config.school, audience: "SCHOOL_APP", email, password, device: Platform.OS });
      if (r.next === "DONE") await login(r.tokens);
    } catch (e) {
      if (e instanceof Refused && e.code === "EMAIL_NOT_CONFIRMED") setUnconfirmed(true);
      throw e;
    }
  });
  return (
    <Screen>
      <View style={{ alignItems: "center", gap: 14, paddingTop: 36, paddingBottom: 12 }}>
        <View style={{ width: 76, height: 76, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: c.main }}><Icon name="car-sport" size={40} color={c.onMain} /></View>
        <T kind="title">{config.name}</T><T kind="soft">Book lessons and see your progress</T>
      </View>
      <Card title="Log in">
        <Input label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="username" />
        <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" onSubmitEditing={go} />
        {problem}
        {unconfirmed && (sent ? <T>A new link is on its way.</T>
          : <Button quiet label="Send the link again" onPress={() => run(async () => { await open(Ok, "POST", "/auth/resend-verification", { school: config.school, email }); setSent(true); })} />)}
        <Button label="Log in" onPress={go} disabled={!email || !password} />
      </Card>
      <Button quiet label="I am a new student" onPress={() => router.push("/register")} />
      <Button quiet label="Forgot password" onPress={() => router.push("/forgot")} />
    </Screen>
  );
}
