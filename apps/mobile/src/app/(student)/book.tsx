import { StudentDetail } from "@lms/shared";
import { router } from "expo-router";
import { get } from "../../lib/api";
import { PickTime } from "../../lib/parts";
import { useMe } from "../../lib/session";
import { Button, Card, Loading, Screen, T, useLoad } from "../../lib/ui";

export default function Book() {
  const me = useMe();
  const { data, error, again } = useLoad(() => get(StudentDetail, `/students/${me.recordId}`), [me.recordId]);
  if (!data) return <Loading error={error} again={again} />;
  if (data.addresses.length === 0) {
    return <Screen><Card title="Where do we pick you up?"><T>Add an address first.</T><Button label="Add an address" onPress={() => router.navigate("/profile")} /></Card></Screen>;
  }
  return <Screen>{data.instructor && <T kind="soft">With {data.instructor.name}, {data.branch.name} time</T>}<PickTime student={data} needsReason={false} /></Screen>;
}
