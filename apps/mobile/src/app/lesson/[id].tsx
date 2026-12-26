import { BookingView, ChangeOutcomeView, Ok, ReportAnswer } from "@lms/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";
import { api, get, getKept, Refused, useOffline } from "../../lib/api";
import { outcomeText } from "../../lib/outcome";
import { Report } from "../../lib/report";
import { useMe } from "../../lib/session";
import { findKeptLesson } from "../../lib/store";
import { showTime, showWhen, STATUS, TONE } from "../../lib/show";
import { Badge, Button, Card, Input, Loading, Screen, T, useAction, useLoad } from "../../lib/ui";

/** Without a connection: the lesson from a list that was kept, when it was never opened by itself. */
async function fromLists(id: string, error: unknown) {
  if (!(error instanceof Refused) || error.code !== "OFFLINE") throw error;
  const found = await findKeptLesson(id);
  if (!found) throw error;
  return BookingView.parse(found);
}

export default function Lesson() {
  const { id } = useLocalSearchParams<{ id: string }>(), offline = useOffline(), me = useMe(), student = me.role === "STUDENT";
  const { run, problem } = useAction(), [asking, setAsking] = useState(false), [reason, setReason] = useState(""), [lost, setLost] = useState("");
  const { data, error, again } = useLoad(async () => {
    const lesson = await getKept(BookingView, `/bookings/${id}`).catch((e) => fromLists(id, e));
    const waiting = lesson.status === "CONFIRMED" && lesson.type === "LESSON" && Date.parse(lesson.startsAt) > Date.now();
    const report = lesson.status === "COMPLETED" && lesson.type === "LESSON" ? (await getKept(ReportAnswer, `/bookings/${id}/report`).catch((e) => { if (e instanceof Refused && e.code === "OFFLINE") return { report: null }; throw e; })).report : null;
    return { lesson, report, outcome: waiting ? await get(ChangeOutcomeView, `/bookings/${id}/change-preview`).catch((e) => { if (e instanceof Refused && e.code === "OFFLINE") return null; throw e; }) : null };
  }, [id]);
  if (!data) return <Loading error={error} again={again} />;
  const { lesson: l, outcome, report } = data, started = Date.parse(l.startsAt) <= Date.now();
  const after = (path: string, body: object) => run(async () => { await api(Ok, "POST", `/bookings/${id}/${path}`, body); await again(); });
  const cancel = () => run(async () => {
    try {
      await api(Ok, "POST", `/bookings/${id}/cancel`, { expected: outcome!.kind, reason: reason.trim() || null });
      setAsking(false);
    } catch (e) {
      if (e instanceof Refused && e.code === "POLICY_RESULT_CHANGED") await again(); // show the new result and ask again
      throw e;
    }
    await again();
  });
  return (
    <Screen refresh={again}>
      <T kind="title">{showWhen(l)}</T>
      <Card><Badge tone={TONE[l.status]}>{STATUS[l.status]}</Badge>
        <T>{l.type === "TEST" ? "Driving test" : "Lesson"} until {showTime(l.endsAt, l.timeZone)}, {l.branch} time</T>
        <T>{student ? `With ${l.instructor.name}` : l.student.name}, {l.car}</T>
        {l.pickup && <T>Pick up: {l.pickup}</T>}
        {!student && l.pickup && <Button quiet label="Open the map" icon="map-outline" onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(l.pickup!)}`)} />}
        {(l.status === "CANCELLED" || (l.status === "RELEASED" && l.cancelReason)) && <T kind="soft">Cancelled by the {l.cancelledBy === "STUDENT" ? "student" : "school"}{l.cancelReason ? `: ${l.cancelReason}` : ""}</T>}
      </Card>
      {problem}
      {l.status === "HELD" && student && !offline && <Card title="The school has not confirmed it yet">
        <T>The time is kept for you. You get a message when the school answers.</T>
        <Button quiet label="I do not want it any more" onPress={() => after("cancel", { expected: "FREE" })} />
      </Card>}
      {outcome && <Card title="Change this lesson">
        <T>{student ? outcomeText(outcome) : "A change by you is always free for the student."}</T>
        <Button label="Move it" icon="swap-horizontal-outline" onPress={() => router.push(`/lesson/move?id=${l.id}`)} />
        {asking ? (
          <>
            {!student && <Input label="Reason" value={reason} onChangeText={setReason} maxLength={300} />}
            <Button label="Yes, cancel the lesson" onPress={cancel} disabled={!student && !reason.trim()} /><Button quiet label="Keep the lesson" onPress={() => setAsking(false)} />
          </>
        ) : <Button quiet label="Cancel it" onPress={() => setAsking(true)} />}
      </Card>}
      {report && <Report id={l.id} report={report} student={student} again={again} />}
      {!student && !report && l.type === "LESSON" && ((l.status === "CONFIRMED" && Date.parse(l.startsAt) - Date.now() < 86_400_000) || (l.status === "COMPLETED" && !offline)) && (
        <Button label={l.status === "COMPLETED" ? "Write the lesson notes" : "Teach this lesson"} onPress={() => router.push(`/teach/${l.id}`)} />
      )}
      {l.status === "CONFIRMED" && l.type === "TEST" && <Card><T>To change a driving test, call the school.</T></Card>}
      {!student && !offline && started && l.status === "CONFIRMED" && l.type === "LESSON" && <Card title="Without lesson notes">
        <Input label="Minutes lost because you were late" value={lost} onChangeText={setLost} keyboardType="number-pad" placeholder="0" hint="They go back to the student" />
        <Button label="The lesson is done" onPress={() => after("complete", { lostMinutes: Number(lost || 0) })} />
        <Button quiet label="The student did not come" onPress={() => after("no-show", {})} />
      </Card>}
    </Screen>
  );
}
