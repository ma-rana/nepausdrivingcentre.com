import { Content, Ok } from "@lms/shared";
import { router, useLocalSearchParams } from "expo-router";
import { api, getKept, useOffline } from "../../lib/api";
import { CardText } from "../../lib/card";
import { useMe } from "../../lib/session";
import { Button, Card, Loading, Screen, T, useAction, useLoad } from "../../lib/ui";

export default function OneCard() {
  const { id } = useLocalSearchParams<{ id: string }>(), { role } = useMe(), offline = useOffline(), { run, problem } = useAction();
  const { data, error, again } = useLoad(() => getKept(Content, "/lesson-cards"), []);
  if (!data) return <Loading error={error} again={again} />;
  const card = data.cards.find((c) => c.id === id);
  if (!card) return <Screen><Card><T>This card is not available now.</T></Card></Screen>;
  return (
    <Screen>
      <T kind="title">{data.skills.find((s) => s.id === card.skillId)?.name}</T>
      <CardText card={card} />
      {problem}
      {role === "STUDENT" && !offline && (card.read ? <T kind="soft">You have read this card.</T>
        : <Button label="I have read it" onPress={() => run(async () => { await api(Ok, "POST", `/lesson-cards/${id}/read`, {}); if (router.canGoBack()) router.back(); else await again(); })} />)}
    </Screen>
  );
}
