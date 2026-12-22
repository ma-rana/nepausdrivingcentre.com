import { BookingList, InstructorDetail, Ok } from "@lms/shared";
import { useState } from "react";
import { api, get } from "../../lib/api";
import { LessonLink } from "../../lib/parts";
import { useMe } from "../../lib/session";
import { showDate } from "../../lib/show";
import { Button, Card, Input, Loading, Row, Screen, T, useAction, useLoad } from "../../lib/ui";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
type Range = { startTime: string; endTime: string };
const toText = (list: Range[]) => list.map((r) => `${r.startTime}-${r.endTime}`).join(", ");
/** "9:00-12:00, 13:00-17:00". The API checks the times. */
const toRanges = (text: string): Range[] => text.split(",").map((p) => p.trim()).filter(Boolean).map((p) => {
  const [a = "", b = ""] = p.split(/\s*[-–]\s*/);
  return { startTime: a.padStart(5, "0"), endTime: b.padStart(5, "0") };
});

export default function Hours() {
  const me = useMe(), path = `/instructors/${me.recordId}`;
  const { run, problem } = useAction(), [week, setWeek] = useState<Record<number, string>>({}), [date, setDate] = useState(""), [day, setDay] = useState(""), [saved, setSaved] = useState(false);
  const { data, error, again } = useLoad(async () => {
    const [i, affected] = await Promise.all([get(InstructorDetail, path), get(BookingList, `${path}/affected-lessons`)]);
    return { i, affected: affected.items };
  }, [path]);
  if (!data) return <Loading error={error} again={again} />;
  const { i, affected } = data;
  const textOf = (n: number) => week[n] ?? toText(i.hours.filter((h) => h.weekday === n));
  const setOne = (d: string, ranges: Range[] | null) => run(async () => { await api(Ok, "PUT", `${path}/days/${d}`, { ranges }); setDate(""); setDay(""); await again(); });
  return (
    <Screen refresh={again}>
      {error && <T kind="bad">{error}</T>}
      {problem}
      {affected.length > 0 && <Card title="Booked lessons outside your hours"><T>They stay booked. Open one to move or cancel it, or keep it.</T>{affected.map((l) => <LessonLink key={l.id} lesson={l} who="student" />)}</Card>}
      <Card title="Weekly hours">
        <T kind="soft">{i.branch} time. Write 09:00-12:00, 13:00-17:00. Leave a day empty when you do not work.</T>
        {DAYS.map((name, n) => <Input key={name} label={name} value={textOf(n + 1)} onChangeText={(t) => { setSaved(false); setWeek({ ...week, [n + 1]: t }); }} />)}
        {saved && <T kind="strong">Saved</T>}
        <Button label="Save weekly hours" onPress={() => run(async () => {
          await api(Ok, "PUT", `${path}/hours`, { days: DAYS.map((_, n) => ({ weekday: n + 1, ranges: toRanges(textOf(n + 1)) })) });
          setWeek({}); await again(); setSaved(true);
        })} />
      </Card>
      <Card title="One different day">
        {i.days.map((d) => <Card key={d.date}><T>{showDate(d.date)}: {toText(d.ranges) || "not working"}</T><Button quiet label="Use weekly hours" onPress={() => setOne(d.date, null)} /></Card>)}
        <Input label="Date" value={date} onChangeText={setDate} placeholder="2027-01-26" hint="Year-month-day" maxLength={10} />
        <Input label="Hours on that day" value={day} onChangeText={setDay} placeholder="09:00-12:00" />
        <Row><Button label="Save this day" disabled={!date || !day} onPress={() => setOne(date, toRanges(day))} /><Button quiet label="Not working" disabled={!date} onPress={() => setOne(date, [])} /></Row>
      </Card>
    </Screen>
  );
}
