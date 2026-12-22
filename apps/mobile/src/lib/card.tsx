import type { CardView } from "@lms/shared";
import { Card, T } from "./ui";

export function CardText({ card: c }: { card: CardView }) {
  return (
    <>
      <Card title="Goal"><T>{c.goal}</T></Card>
      <Card title="Steps">{c.steps.map((s, n) => <T key={n}>{n + 1}. {s}</T>)}</Card>
      <Card title="Common mistake"><T>{c.commonMistake}</T></Card>
      <Card title="Safety check"><T>{c.safetyCheck}</T></Card>
      {c.note !== "" && <Card title={c.state === "WA" ? "In Western Australia" : "In Victoria"}><T>{c.note}</T></Card>}
    </>
  );
}
