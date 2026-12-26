import { Account, BookingList, Content, MyPolicies, StudentDetail } from "@lms/shared";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { getKept } from "../../lib/api";
import { LessonLink } from "../../lib/parts";
import { useMe } from "../../lib/session";
import { hours } from "../../lib/show";
import { Button, Card, Empty, Links, Loading, Screen, T, useColours, useLoad } from "../../lib/ui";

const WAITING: Record<string, string> = {
  PENDING: "The school still has to check your learner licence and approve you.", ON_HOLD: "Your lessons are on hold. Please call the school.",
  LEFT: "Your account is closed. Please call the school.", PASSED: "You passed. Congratulations!",
};

export default function Home() {
  const me = useMe(), c = useColours();
  const { data, error, again } = useLoad(async () => {
    const [student, account, lessons, policies, content] = await Promise.all([
      getKept(StudentDetail, `/students/${me.recordId}`), getKept(Account, `/students/${me.recordId}/account`), getKept(BookingList, `/students/${me.recordId}/bookings`), getKept(MyPolicies, "/me/policies"), getKept(Content, "/lesson-cards")]);
    const card = content.cards.find((x) => x.id === content.nextCardId);
    return { student, account, cards: content.cards.length, card: card && !card.read ? { id: card.id, name: content.skills.find((s) => s.id === card.skillId)?.name ?? "" } : null, mustAccept: policies.items.some((p) => !p.accepted), next: lessons.items.filter((l) => (l.status === "CONFIRMED" || l.status === "HELD") && Date.parse(l.endsAt) > Date.now()).at(-1) };
  }, [me.recordId]);
  if (!data) return <Loading error={error} again={again} />;
  const { student, account, next, mustAccept, card, cards } = data, fees = account.lateFees.filter((f) => f.state === "OPEN").length;
  const lessons = Math.floor(account.balanceMinutes / account.lessonMinutes);
  return (
    <Screen refresh={again}>
      <T kind="title">Hello, {me.name}</T>
      {error && <T kind="bad">{error}</T>}
      {WAITING[student.status] && <Card><T>{WAITING[student.status]}</T></Card>}
      {mustAccept && <Card title="Before you book"><T>Please read and accept the school's policies.</T><Button label="Read them" onPress={() => router.push("/policies")} /></Card>}
      <View style={{ borderRadius: 22, padding: 20, gap: 6, backgroundColor: c.main }}>
        <Text style={{ fontSize: 15, color: c.onMain }}>Lesson time left</Text>
        <Text style={{ fontSize: 40, lineHeight: 46, fontWeight: "700", letterSpacing: -1, color: c.onMain }}>{hours(account.balanceMinutes)}</Text>
        <Text style={{ fontSize: 15, color: c.onMain }}>{lessons < 1 ? "You need more lesson time to book." : lessons === 1 ? "Enough for 1 lesson" : `Enough for ${lessons} lessons`}</Text>
        {student.status === "ACTIVE" && <Pressable accessibilityRole="button" onPress={() => (lessons < 1 ? router.push("/payments") : router.navigate("/book"))} style={({ pressed }) => ({ marginTop: 10, minHeight: 50, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: c.onMain, opacity: pressed ? 0.85 : 1 })}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: c.main }}>{lessons < 1 ? "Buy lesson time" : "Book a lesson"}</Text></Pressable>}
      </View>
      {fees > 0 && <Card><T kind="bad">You have a late fee to pay.</T></Card>}
      <T kind="heading">Next lesson</T>
      {next ? <LessonLink lesson={next} who="instructor" /> : <Empty icon="calendar-outline" title="Nothing booked yet" />}
      {card && <Card title="Before your next lesson"><T>Read the card: {card.name}. It takes 2 minutes.</T><Button label="Read the card" icon="book-outline" onPress={() => router.push(`/card/${card.id}`)} /></Card>}
      <Links items={[{ icon: "trending-up-outline", label: "My driving progress", onPress: () => router.push(`/progress/${me.recordId}`) }, cards > 0 && { icon: "book-outline", label: "Lesson cards", onPress: () => router.push("/cards") }, { icon: "card-outline", label: "Buy and payments", onPress: () => router.push("/payments") }]} />
    </Screen>
  );
}
