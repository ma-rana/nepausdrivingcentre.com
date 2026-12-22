import { Account, BookingList, Content, MyPolicies, StudentDetail } from "@lms/shared";
import { router } from "expo-router";
import { getKept } from "../../lib/api";
import { LessonLink } from "../../lib/parts";
import { useMe } from "../../lib/session";
import { hours } from "../../lib/show";
import { Button, Card, Loading, Screen, T, useLoad } from "../../lib/ui";

const WAITING: Record<string, string> = {
  PENDING: "The school still has to check your learner licence and approve you.", ON_HOLD: "Your lessons are on hold. Please call the school.",
  LEFT: "Your account is closed. Please call the school.", PASSED: "You passed. Congratulations!",
};

export default function Home() {
  const me = useMe();
  const { data, error, again } = useLoad(async () => {
    const [student, account, lessons, policies, content] = await Promise.all([
      getKept(StudentDetail, `/students/${me.recordId}`), getKept(Account, `/students/${me.recordId}/account`), getKept(BookingList, `/students/${me.recordId}/bookings`), getKept(MyPolicies, "/me/policies"), getKept(Content, "/lesson-cards")]);
    const card = content.cards.find((c) => c.id === content.nextCardId);
    return { student, account, cards: content.cards.length, card: card && !card.read ? { id: card.id, name: content.skills.find((s) => s.id === card.skillId)?.name ?? "" } : null, mustAccept: policies.items.some((p) => !p.accepted), next: lessons.items.filter((l) => (l.status === "CONFIRMED" || l.status === "HELD") && Date.parse(l.endsAt) > Date.now()).at(-1) };
  }, [me.recordId]);
  if (!data) return <Loading error={error} again={again} />;
  const { student, account, next, mustAccept, card, cards } = data, fees = account.lateFees.filter((f) => f.state === "OPEN").length;
  return (
    <Screen refresh={again}>
      <T kind="title">Hello, {me.name}</T>
      {error && <T kind="bad">{error}</T>}
      {WAITING[student.status] && <Card><T>{WAITING[student.status]}</T></Card>}
      {mustAccept && <Card title="Before you book"><T>Please read and accept the school's policies.</T><Button label="Read them" onPress={() => router.push("/policies")} /></Card>}
      <T kind="heading">Next lesson</T>
      {next ? <LessonLink lesson={next} who="instructor" /> : <Card><T>Nothing booked yet.</T></Card>}
      {card && <Card title="Before your next lesson"><T>Read the card: {card.name}. It takes 2 minutes.</T><Button label="Read the card" onPress={() => router.push(`/card/${card.id}`)} /></Card>}
      <Card title="Lesson time left">
        <T kind="title">{hours(account.balanceMinutes)}</T>
        {account.balanceMinutes < account.lessonMinutes && <T>You need more lesson time to book.</T>}
        {fees > 0 && <T kind="bad">You have a late fee to pay.</T>}
        <Button quiet label="Buy and payments" onPress={() => router.push("/payments")} />
      </Card>
      <Button quiet label="My driving progress" onPress={() => router.push(`/progress/${me.recordId}`)} />
      {cards > 0 && <Button quiet label="Lesson cards" onPress={() => router.push("/cards")} />}
      {student.status === "ACTIVE" && <Button label="Book a lesson" onPress={() => router.navigate("/book")} />}
    </Screen>
  );
}
