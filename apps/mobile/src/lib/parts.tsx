import { addDays, Availability, branchToday, Created, policyText, type BookingView, type StudentDetail } from "@lms/shared";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { api, get, Refused } from "./api";
import { connectPhone } from "./push";
import { showDate, showTime, showWhen, STATUS, TONE } from "./show";
import { Badge, Button, Card, Choice, Empty, Icon, Input, Loading, Row, T, useAction, useColours, useLoad } from "./ui";

export function LessonLink({ lesson: l, who }: { lesson: BookingView; who: "student" | "instructor" }) {
  const c = useColours(), [weekday, day, month] = showDate(l.date).replace(",", "").split(" ");
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push(`/lesson/${l.id}`)} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      accessibilityLabel={`${showWhen(l)}, ${l.type === "TEST" ? "driving test, " : ""}${l[who].name}, ${STATUS[l.status]}`}>
      <View style={{ flexDirection: "row", gap: 14, alignItems: "center", padding: 14, borderRadius: 18, borderWidth: 1, borderColor: c.line, backgroundColor: c.card }}>
        <View style={{ width: 58, borderRadius: 14, paddingVertical: 8, alignItems: "center", backgroundColor: c.tint }}>
          <Text style={{ fontSize: 13, color: c.soft }}>{weekday}</Text><Text style={{ fontSize: 21, fontWeight: "700", color: c.main }}>{day}</Text><Text style={{ fontSize: 13, color: c.soft }}>{month}</Text>
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <T kind="strong">{showTime(l.startsAt, l.timeZone)}</T><T>{l.type === "TEST" ? "Driving test, " : ""}{l[who].name}</T>
          {who === "student" && l.pickup && <T kind="soft">{l.pickup}</T>}
          <Badge tone={TONE[l.status]}>{STATUS[l.status]}</Badge>
        </View>
        <Icon name="chevron-forward" size={18} color={c.soft} />
      </View>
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
      {data.days.every((d) => d.times.length === 0) && <Empty icon="calendar-outline" title="No free times in this week"><T kind="soft">Try a later one.</T></Empty>}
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
