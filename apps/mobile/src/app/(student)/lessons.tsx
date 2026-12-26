import { BookingList } from "@lms/shared";
import { getKept } from "../../lib/api";
import { LessonLink } from "../../lib/parts";
import { useMe } from "../../lib/session";
import { Empty, Loading, Screen, T, useLoad } from "../../lib/ui";

export default function Lessons() {
  const me = useMe();
  const { data, error, again } = useLoad(() => getKept(BookingList, `/students/${me.recordId}/bookings`), [me.recordId]);
  if (!data) return <Loading error={error} again={again} />;
  const isNext = (l: (typeof data.items)[number]) => (l.status === "CONFIRMED" || l.status === "HELD") && Date.parse(l.endsAt) > Date.now();
  const next = data.items.filter(isNext).reverse(), before = data.items.filter((l) => !isNext(l));
  return (
    <Screen refresh={again}>
      {error && <T kind="bad">{error}</T>}
      <T kind="heading">Coming up</T>
      {next.length === 0 && <Empty icon="calendar-outline" title="Nothing booked yet" />}
      {next.map((l) => <LessonLink key={l.id} lesson={l} who="instructor" />)}
      {before.length > 0 && <T kind="heading">Earlier and cancelled</T>}
      {before.map((l) => <LessonLink key={l.id} lesson={l} who="instructor" />)}
    </Screen>
  );
}
