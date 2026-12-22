import { Content } from "@lms/shared";
import { router } from "expo-router";
import { Pressable } from "react-native";
import { getKept } from "../lib/api";
import { Card, Loading, Screen, T, useLoad } from "../lib/ui";

export default function Cards() {
  const { data, error, again } = useLoad(() => getKept(Content, "/lesson-cards"), []);
  if (!data) return <Loading error={error} again={again} />;
  const list = data.skills.flatMap((s) => { const c = data.cards.find((c) => c.skillId === s.id && c.published); return c ? [{ s, c }] : []; });
  return (
    <Screen refresh={again}>
      {list.length === 0 && <Card><T>Your school is still preparing the cards.</T></Card>}
      {list.map(({ s, c }) => (
        <Pressable key={c.id} accessibilityRole="link" onPress={() => router.push(`/card/${c.id}`)}>
          <Card><T kind="strong">{s.name}</T><T>{c.goal}</T>{c.read && <T kind="soft">You have read this</T>}</Card>
        </Pressable>
      ))}
    </Screen>
  );
}
