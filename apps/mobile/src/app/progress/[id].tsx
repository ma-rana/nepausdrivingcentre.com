import { Progress, RATINGS } from "@lms/shared";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable } from "react-native";
import { getKept } from "../../lib/api";
import { showDate } from "../../lib/show";
import { Card, Loading, Screen, T, useLoad } from "../../lib/ui";

export default function DrivingProgress() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, again } = useLoad(() => getKept(Progress, `/students/${id}/progress`), [id]);
  if (!data) return <Loading error={error} again={again} />;
  const done = data.skills.filter((s) => s.rating === 4).length;
  return (
    <Screen refresh={again}>
      <Card title={data.ready ? "Every skill is independent" : `${done} of ${data.skills.length} skills independent`}>
        <T>{data.ready ? "Talk with the instructor about booking the driving test." : data.lessons === 1 ? "After 1 lesson." : `After ${data.lessons} lessons.`}</T>
        <T kind="soft">This is the instructor's opinion. It does not promise a result in the test.</T>
      </Card>
      <Card title="Skills">{data.skills.length === 0 ? <T>The school has not made the list yet.</T> : data.skills.map((s) => (
        <T key={s.id}>{s.name}: {s.rating ? `${RATINGS[s.rating]} (${showDate(s.ratedOn!)})` : "Not started"}</T>
      ))}</Card>
      <T kind="heading">Lesson notes</T>
      {data.reports.length === 0 && <Card><T>None yet.</T></Card>}
      {data.reports.map((r) => (
        <Pressable key={r.bookingId} accessibilityRole="link" onPress={() => router.push(`/lesson/${r.bookingId}`)}>
          <Card><T kind="strong">{showDate(r.date)}</T>{r.feedback && <T>{r.feedback}</T>}{r.next && <T kind="soft">Next: {r.next}</T>}</Card>
        </Pressable>
      ))}
      <Card title="Your driving hours"><T>This app is not an official log book. Write your hours in the official one.</T>
        {data.logBook && <><T>{data.logBook.wording}</T><T>{data.logBook.requiredHours} hours are needed, {data.logBook.nightHours} of them at night.</T></>}</Card>
    </Screen>
  );
}
