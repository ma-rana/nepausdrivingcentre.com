import { BookingView, ChangeOutcomeView, StudentDetail } from "@lms/shared";
import { useLocalSearchParams } from "expo-router";
import { get } from "../../lib/api";
import { PickTime } from "../../lib/parts";
import { useMe } from "../../lib/session";
import { showWhen } from "../../lib/show";
import { Loading, Screen, useLoad } from "../../lib/ui";
import { outcomeText } from "../../lib/outcome";

export default function Move() {
  const { id } = useLocalSearchParams<{ id: string }>(), student = useMe().role === "STUDENT";
  const { data, error, again } = useLoad(async () => {
    const moving = await get(BookingView, `/bookings/${id}`);
    const [outcome, person] = await Promise.all([get(ChangeOutcomeView, `/bookings/${id}/change-preview`), get(StudentDetail, `/students/${moving.student.id}`)]);
    return { moving, outcome, person };
  }, [id]);
  if (!data) return <Loading error={error} again={again} />;
  const { moving, outcome, person } = data;
  return (
    <Screen>
      <PickTime student={person} moving={moving} needsReason={!student} body={{ expected: outcome.kind }}
        note={`Now: ${showWhen(moving)}. ${student ? outcomeText(outcome) : "A change by you is always free for the student."}`} />
    </Screen>
  );
}
