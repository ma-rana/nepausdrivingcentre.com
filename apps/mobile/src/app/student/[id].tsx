import { BookingList, Ok, StudentDetail } from "@lms/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";
import { api, get } from "../../lib/api";
import { LessonLink, PickTime } from "../../lib/parts";
import { showDate } from "../../lib/show";
import { Button, Card, Empty, Input, Links, Loading, Screen, T, useAction, useLoad } from "../../lib/ui";

export default function Student() {
  const { id } = useLocalSearchParams<{ id: string }>(), { run, problem } = useAction(), [ends, setEnds] = useState(""), [booking, setBooking] = useState(false);
  const { data, error, again } = useLoad(async () => {
    const [s, lessons] = await Promise.all([get(StudentDetail, `/students/${id}`), get(BookingList, `/students/${id}/bookings`)]);
    return { s, lessons: lessons.items.slice(0, 10) };
  }, [id]);
  if (!data) return <Loading error={error} again={again} />;
  const { s, lessons } = data;
  return (
    <Screen refresh={again}>
      <T kind="title">{s.name}</T>
      <Links items={[s.phone ? { icon: "call-outline", label: `Call ${s.phone}`, onPress: () => Linking.openURL(`tel:${s.phone!.replace(/[^\d+]/g, "")}`) } : false, { icon: "trending-up-outline", label: "Driving progress", onPress: () => router.push(`/progress/${id}`) }]} />
      <Card title="Learner licence">
        <T>{s.licenceExpiresOn ? `Checked. It ends on ${showDate(s.licenceExpiresOn)} ${s.licenceExpiresOn.slice(0, 4)}.` : "Not checked yet."}</T>
        <T kind="soft">Look at the licence. Do not write down its number or take a photo.</T>
        <Input label="Licence ends" value={ends} onChangeText={setEnds} placeholder="2028-06-30" hint="Year-month-day" maxLength={10} />
        {problem}
        <Button label="I have seen the licence" disabled={!ends} onPress={() => run(async () => { await api(Ok, "POST", `/students/${id}/licence-check`, { expiresOn: ends }); setEnds(""); await again(); })} />
      </Card>
      {booking ? <PickTime student={s} needsReason /> : s.status === "ACTIVE" && <Button label="Book a lesson" icon="add-circle-outline" onPress={() => setBooking(true)} />}
      <T kind="heading">Lessons with you</T>
      {lessons.length === 0 && <Empty icon="calendar-outline" title="None yet" />}
      {lessons.map((l) => <LessonLink key={l.id} lesson={l} who="student" />)}
    </Screen>
  );
}
