import { addDays, Calendar } from "@lms/shared";
import { useState } from "react";
import { get, getKept, Refused, useOffline } from "../../lib/api";
import { Unsent } from "../../lib/drafts";
import { LessonLink } from "../../lib/parts";
import { showDate } from "../../lib/show";
import { Button, Card, Choice, Loading, Row, Screen, T, useLoad } from "../../lib/ui";

export default function Lessons() {
  const [view, setView] = useState<"1" | "7">("1"), [from, setFrom] = useState<string | null>(null), offline = useOffline();
  const { data, error, again } = useLoad(async () => {
    // The coming week is kept on the phone. Without a connection it is shown, whatever day was asked for.
    const week = () => getKept(Calendar, "/bookings?days=7");
    if (!from && view === "7") return { ...(await week()), span: 7 };
    try {
      const answer = await get(Calendar, `/bookings?days=${view}${from ? `&from=${from}` : ""}`);
      void week().catch(() => {});
      return { ...answer, span: Number(view) };
    } catch (e) {
      if (e instanceof Refused && e.code === "OFFLINE") return { ...(await week()), span: 7 };
      throw e;
    }
  }, [view, from]);
  if (!data) return <Loading error={error} again={again} />;
  const days = Array.from({ length: data.span }, (_, i) => addDays(data.from, i));
  return (
    <Screen refresh={again}>
      <Unsent />
      <Choice value={view} onChange={setView} options={[{ value: "1", label: "Day" }, { value: "7", label: "Week" }]} />
      <Row>
        <Button quiet label="Earlier" onPress={() => setFrom(addDays(data.from, -Number(view)))} /><Button quiet label="Today" onPress={() => setFrom(null)} />
        <Button quiet label="Later" onPress={() => setFrom(addDays(data.from, Number(view)))} />
      </Row>
      {error && <T kind="bad">{error}</T>}
      {days.map((d) => {
        const list = data.items.filter((l) => l.date === d);
        return [<T key={d} kind="heading">{d === data.today && !offline ? "Today, " : ""}{showDate(d)}</T>,
          list.length === 0 ? <Card key={`${d}-none`}><T kind="soft">No lessons</T></Card> : list.map((l) => <LessonLink key={l.id} lesson={l} who="student" />)];
      })}
    </Screen>
  );
}
