import { FinishInput, Ok } from "@lms/shared";
import { router } from "expo-router";
import { z } from "zod";
import { api, Refused } from "./api";
import { useMe } from "./session";
import { readDrafts, removeDraft } from "./store";
import { Button, Card, T, useAction, useLoad } from "./ui";

/** What the instructor has filled in. `ready` = Finish was pressed, and only the connection was missing. */
export const Draft = z.object({
  startedAt: z.string().nullable(), today: z.string().nullable(), ratings: z.record(z.string(), z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])), feedback: z.string(), next: z.string().nullable(), lost: z.string(),
  asked: z.array(z.string()).nullable(), answers: z.record(z.string(), z.string()), skipped: z.boolean(), ready: z.unknown().optional(),
});
export type Draft = z.infer<typeof Draft>;
export const emptyDraft: Draft = { startedAt: null, today: null, ratings: {}, feedback: "", next: null, lost: "", asked: null, answers: {}, skipped: false };

export const sendFinish = (id: string, body: unknown) => api(Ok, "POST", `/bookings/${id}/finish`, FinishInput.parse(body));

/** Notes that waited for a signal. They are sent by themselves; a refusal is shown and never hidden. */
export function Unsent() {
  const me = useMe(), { run, problem } = useAction();
  const { data, again } = useLoad(async () => {
    const waiting: string[] = [], refused: { id: string; why: string }[] = [];
    for (const { id, value } of await readDrafts(me.id)) {
      const draft = Draft.safeParse(value).data;
      if (!draft?.ready) continue;
      try {
        await sendFinish(id, draft.ready);
        await removeDraft(me.id, id);
      } catch (e) {
        if (e instanceof Refused && e.code !== "OFFLINE" && e.status < 500) refused.push({ id, why: e.message });
        else waiting.push(id);
      }
    }
    return { waiting, refused };
  }, [me.id]);
  if (!data || (!data.waiting.length && !data.refused.length)) return null;
  return (
    <Card title="Lesson notes on this phone">
      {data.waiting.length > 0 && <><T>{data.waiting.length === 1 ? "1 lesson waits" : `${data.waiting.length} lessons wait`} for a connection.</T><Button quiet label="Send now" onPress={again} /></>}
      {data.refused.map((r) => <Card key={r.id}><T kind="bad">{r.why}</T><Button quiet label="Open the notes" onPress={() => router.push(`/teach/${r.id}`)} />
        <Button quiet label="Delete these notes" onPress={() => run(async () => { await removeDraft(me.id, r.id); await again(); })} /></Card>)}
      {problem}
    </Card>
  );
}
