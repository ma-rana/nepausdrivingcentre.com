import { StudentList } from "@lms/shared";
import { router } from "expo-router";
import { useState } from "react";
import { get } from "../../lib/api";
import { Button, Empty, Links, Loading, Screen, T, useLoad } from "../../lib/ui";

export default function Students() {
  const [pages, setPages] = useState(1);
  const { data, error, again } = useLoad(async () => {
    const items: StudentList["items"] = [];
    let cursor: string | null = null;
    for (let n = 0; n < pages; n++) {
      const page: StudentList = await get(StudentList, `/students${cursor ? `?cursor=${cursor}` : ""}`);
      items.push(...page.items);
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    return { items, more: !!cursor };
  }, [pages]);
  if (!data) return <Loading error={error} again={again} />;
  return (
    <Screen refresh={again}>
      {error && <T kind="bad">{error}</T>}
      {data.items.length === 0 && <Empty icon="people-outline" title="No students yet"><T kind="soft">The school gives them to you.</T></Empty>}
      {data.items.length > 0 && <Links items={data.items.map((s) => ({ person: s.name, label: s.name, onPress: () => router.push(`/student/${s.id}`) }))} />}
      {data.more && <Button label="Show more" onPress={() => setPages(pages + 1)} />}
    </Screen>
  );
}
