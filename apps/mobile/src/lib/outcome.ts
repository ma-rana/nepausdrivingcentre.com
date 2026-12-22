import { formatAud, type ChangeOutcomeView } from "@lms/shared";
import type { z } from "zod";

/** What a change costs, in plain words. The API decided it. */
export function outcomeText(o: z.output<typeof ChangeOutcomeView>): string {
  if (o.kind === "SESSION_USED") return "It is late, so this session is used and does not come back. If another student takes the time, you get it back.";
  if (o.kind === "LATE_FEE") return `It is late, so there is a fee of ${formatAud(o.feeCents)}. Your session comes back. If another student takes the time, there is no fee.`;
  if (o.kind === "FREE_LATE") return "It is late, but this first time is free. Your session comes back.";
  return "This is free. Your session comes back.";
}
