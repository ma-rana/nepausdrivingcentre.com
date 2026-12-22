import { addDays, Calendar } from "@lms/shared";
import { useState } from "react";
import { get } from "../../lib/api";
import { LessonLink } from "../../lib/parts";
import { showDate } from "../../lib/show";
import { Button, Card, Choice, Loading, Row, Screen, T, useLoad } from "../../lib/ui";

export default function Lessons() {
  const [view, setView] = useState<"1" | "7">("1"), [from, setFrom] = useState<string | null>(null);
  const { data, error, again } = useLoad(() => get(Calendar, `/bookings?days=${view}${from ? `&from=${from}` : ""}`), [view, from]);
  if (!data) return <Loading error={error} again={again} />;
  const days = Array.from({ length: Number(view) }, (_, i) => addDays(data.from, i));
  return (
    <Screen refresh={again}>
      <Choice value={view} onChange={setView} options={[{ value: "1", label: "Day" }, { value: "7", label: "Week" }]} />
      <Row>
        <Button quiet label="Earlier" onPress={() => setFrom(addDays(data.from, -Number(view)))} /><Button quiet label="Today" onPress={() => setFrom(null)} />
        <Button quiet label="Later" onPress={() => setFrom(addDays(data.from, Number(view)))} />
      </Row>
      {error && <T kind="bad">{error}</T>}
      {days.map((d) => {
        const list = data.items.filter((l) => l.date === d);
        return [<T key={d} kind="heading">{d === data.today ? "Today, " : ""}{showDate(d)}</T>,
          list.length === 0 ? <Card key={`${d}-none`}><T kind="soft">No lessons</T></Card> : list.map((l) => <LessonLink key={l.id} lesson={l} who="student" />)];
      })}
    </Screen>
  );
}
