import { Ok, RATINGS, SKETCH_MAX_BYTES, SketchView, type ReportView } from "@lms/shared";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useState } from "react";
import { Image } from "react-native";
import { api, get, Refused } from "./api";
import { Button, Card, Choice, T, useAction } from "./ui";
import type { z } from "zod";

type View = z.infer<typeof ReportView>;

export function Report({ id, report: r, student, again }: { id: string; report: View; student: boolean; again: () => Promise<void> }) {
  const { run, problem } = useAction(), [photo, setPhoto] = useState<string | null>(null), [picked, setPicked] = useState<Record<string, string>>({});
  const show = () => run(async () => { setPhoto((await get(SketchView, `/bookings/${id}/sketch`)).jpeg); });
  const add = (camera: boolean) => run(async () => {
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Refused(0, "NO_CAMERA", "Allow the camera in your phone's settings, or choose a photo.");
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.4, base64: true, exif: false };
    const { assets } = await (camera ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options));
    const data = assets?.[0]?.base64;
    if (!data) return;
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    if (bytes.length > SKETCH_MAX_BYTES) throw new Refused(0, "PHOTO_TOO_BIG", "This photo is too big");
    await api(Ok, "PUT", `/bookings/${id}/sketch`, undefined, bytes);
    setPhoto(null);
    await again();
  });
  const open = r.quiz.filter((q) => q.answer === null);
  return (
    <>
      <Card title="How it went">
        {r.ratings.map((s) => <T key={s.skill}>{s.skill}: {RATINGS[s.rating]}</T>)}
        {r.feedback && <T kind="strong">{r.feedback}</T>}
        {r.next && <T>Next time: {r.next}</T>}
        {student && r.nextCardId && <Button quiet label="Read the card for next time" onPress={() => router.push(`/card/${r.nextCardId}`)} />}
        {r.hasSketch && !photo && <Button quiet label="See the sketch" onPress={show} />}
        {photo && <Image source={{ uri: `data:image/jpeg;base64,${photo}` }} accessibilityLabel="Sketch from the lesson" resizeMode="contain" style={{ width: "100%", height: 320 }} />}
        {!student && r.sketches && <><Button quiet label="Take a photo of the sketch" onPress={() => add(true)} /><Button quiet label="Choose a photo" onPress={() => add(false)} /></>}
        {problem}
      </Card>
      {r.quiz.length > 0 && <Card title="Quick quiz">
        {student && open.length > 0 && <T kind="soft">You do not have to do this. It changes nothing, it only helps you remember.</T>}
        {!student && open.length > 0 && <T kind="soft">Skipped. The student can answer at home.</T>}
        {r.quiz.map((q) => q.answer === null ? student && (
          <Card key={q.id}>
            <Choice label={q.text} value={picked[q.id] ?? null} onChange={(v) => setPicked({ ...picked, [q.id]: v })} options={q.options.map((o) => ({ value: o, label: o }))} />
            <Button label="Check my answer" disabled={!picked[q.id]} onPress={() => run(async () => { await api(Ok, "POST", `/bookings/${id}/quiz`, { questionId: q.id, answer: picked[q.id] }); await again(); })} />
          </Card>
        ) : (
          <Card key={q.id}><T kind="strong">{q.text}</T><T>{q.answer === q.right ? `Right: ${q.answer}` : `Not quite: ${q.answer}. The answer is: ${q.right}`}</T><T kind="soft">{q.explanation}</T></Card>
        ))}
      </Card>}
    </>
  );
}
