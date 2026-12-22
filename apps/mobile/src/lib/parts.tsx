import { addDays, Availability, branchToday, Created, policyText, type BookingView, type StudentDetail } from "@lms/shared";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";
import { api, get, Refused } from "./api";
import { connectPhone } from "./push";
import { showDate, showTime, showWhen, STATUS } from "./show";
import { Button, Card, Choice, Input, Loading, Row, T, useAction, useLoad } from "./ui";

export function LessonLink({ lesson: l, who }: { lesson: BookingView; who: "student" | "instructor" }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push(`/lesson/${l.id}`)}>
      <Card>
        <T kind="strong">{showWhen(l)}</T>
        <T>{l.type === "TEST" ? "Driving test, " : ""}{l[who].name}{l.status === "CONFIRMED" ? "" : `, ${STATUS[l.status].toLowerCase()}`}</T>
        {who === "student" && l.pickup && <T kind="soft">{l.pickup}</T>}
      </Card>
    </Pressable>
  );
}

/** Free times from the server, then a clear question before anything is booked. */
export function PickTime({ student, moving, note, needsReason, body }: {
  student: Pick<StudentDetail, "id" | "addresses" | "name">; moving?: BookingView; note?: string; needsReason: boolean; body?: object;
}) {
  const [from, setFrom] = useState<string | null>(null), [reason, setReason] = useState(""), [time, setTime] = useState<string | null>(null);
  const [pickup, setPickup] = useState(() => student.addresses.find((a) => a.id === moving?.pickupId)?.id ?? student.addresses[0]?.id ?? null);
  const [other, setOther] = useState<string[]>([]);
  const { run, problem, setError } = useAction();
  const length = moving ? (Date.parse(moving.endsAt) - Date.parse(moving.startsAt)) / 60_000 : null;
  const { data, error, again } = useLoad(() => get(Availability, `/availability?${[
    `studentId=${student.id}`, from && `from=${from}`, pickup && `pickupId=${pickup}`, moving && `movingId=${moving.id}`, length && `minutes=${length}`,
  ].filter(Boolean).join("&")}`), [from, pickup]);
  if (!pickup && !moving) return <Card><T>Add a pick-up address first.</T></Card>;
  if (!data) return <Loading error={error} again={again} />;

  const first = data.days[0]!.date, zone = data.timeZone;
  const turn = (days: number) => { setTime(null); setFrom(addDays(first, days)); };
  const book = () => run(async () => {
    setOther([]);
    try {
      const { id } = await api(Created, "POST", moving ? `/bookings/${moving.id}/move` : "/bookings", {
        ...(moving ? {} : { studentId: student.id }), ...body, startsAt: time, pickupId: pickup, reason: reason.trim() || null,
      });
      void connectPhone(true);
      router.dismissTo("/"); router.push(`/lesson/${id}`);
    } catch (e) {
      if (e instanceof Refused && e.code === "POLICIES_NOT_ACCEPTED") return router.push("/policies");
      const next = e instanceof Refused && e.code === "SLOT_TAKEN" ? (e.details as { next?: string[] } | undefined)?.next : undefined;
      if (next) { setTime(null); setOther(next); await again(); }
      throw e;
    }
  });
  const label = (iso: string) => `${showDate(branchToday(zone, new Date(iso)))}, ${showTime(iso, zone)}`;
  /** Also opens the week of that time, because the question is asked under its day. */
  const pickNext = (iso: string) => { setTime(iso); if (!data.days.some((d) => d.times.includes(iso))) setFrom(branchToday(zone, new Date(iso))); };
  return (
    <>
      {note && <Card><T>{note}</T></Card>}
      {student.addresses.length > 0 && <Choice label="Pick up at" value={pickup} onChange={(v) => { setPickup(v); setTime(null); }} options={student.addresses.map((a) => ({ value: a.id, label: a.label }))} />}
      <Row>{from && <Button quiet label="Earlier" onPress={() => turn(-7)} />}<Button quiet label="Later" onPress={() => turn(7)} /></Row>
      {error && <T kind="bad">{error}</T>}
      {problem}
      {other.length > 0 && <Choice label="Next free times" value={time} onChange={pickNext} options={other.map((t) => ({ value: t, label: label(t) }))} />}
      {data.days.every((d) => d.times.length === 0) && <Card><T>No free times in this week. Try a later one.</T></Card>}
      {data.days.filter((d) => d.times.length).map((d) => (
        <Card key={d.date} title={showDate(d.date)}>
          <Choice value={time} onChange={(t) => { setError(null); setTime(t); }} options={d.times.map((t) => ({ value: t, label: showTime(t, zone) }))} />
          {time && d.times.includes(time) && (
            <>
              <T kind="strong">{moving ? "Move the lesson to" : "Book"} {label(time)}?</T>
              {!moving && <T kind="soft">{data.minutes} minutes. {policyText(data.policy)}</T>}
              {needsReason && <Input label="Reason" value={reason} onChangeText={setReason} maxLength={300} />}
              <Button label={moving ? "Move the lesson" : "Book this lesson"} onPress={book} disabled={needsReason && !reason.trim()} />
            </>
          )}
        </Card>
      ))}
    </>
  );
}
