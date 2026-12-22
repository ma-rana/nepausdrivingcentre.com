// The development checklist between Top Solves and one school.
import { z } from "zod";
import type { Transitions } from "./state";

export const CHECKLIST_STATUSES = ["NOT_STARTED", "IN_PROGRESS", "READY_TO_CHECK", "DONE"] as const;
export type ChecklistStatus = (typeof CHECKLIST_STATUSES)[number];
export type ChecklistSide = "TOP_SOLVES" | "SCHOOL";

/** What the owner may do. Nobody but the owner can finish something that Top Solves built. */
export const OWNER_CHECKLIST: Record<ChecklistSide, Transitions<ChecklistStatus>> = {
  TOP_SOLVES: { NOT_STARTED: [], IN_PROGRESS: [], READY_TO_CHECK: ["DONE", "IN_PROGRESS"], DONE: [] },
  SCHOOL: { NOT_STARTED: ["READY_TO_CHECK"], IN_PROGRESS: ["READY_TO_CHECK"], READY_TO_CHECK: [], DONE: [] },
};
export const TOP_SOLVES_CHECKLIST: Record<ChecklistSide, Transitions<ChecklistStatus>> = {
  TOP_SOLVES: { NOT_STARTED: ["IN_PROGRESS", "READY_TO_CHECK"], IN_PROGRESS: ["READY_TO_CHECK", "NOT_STARTED"], READY_TO_CHECK: ["IN_PROGRESS"], DONE: [] },
  SCHOOL: { NOT_STARTED: ["IN_PROGRESS", "DONE"], IN_PROGRESS: ["DONE"], READY_TO_CHECK: ["DONE", "IN_PROGRESS"], DONE: [] },
};

/** Every new school starts with a copy. */
export const STARTING_CHECKLIST: Record<ChecklistSide, readonly string[]> = {
  TOP_SOLVES: ["Design of the main screens", "Logins, students and instructors", "Bookings, packages and credits", "Lesson cards and driving progress", "Payments and notifications", "Website and owner portal", "Testing, pilot and store release"],
  SCHOOL: ["Logo, colours and photos", "Names and contact details of instructors", "Prices and packages for each branch", "An instructor’s check of the lesson cards", "Stripe account and business details", "About text, contact details and policies", "Pilot students and 12 Android testers"],
};
export const startingChecklist = (schoolId: string) => (Object.keys(STARTING_CHECKLIST) as ChecklistSide[]).flatMap((side) =>
  STARTING_CHECKLIST[side].map((title, position) => ({ schoolId, side, title, position })));

export const ChecklistView = z.object({ items: z.array(z.object({
  id: z.uuid(), side: z.enum(["TOP_SOLVES", "SCHOOL"]), title: z.string(), status: z.enum(CHECKLIST_STATUSES),
  plannedFor: z.string().nullable(), approvedOn: z.string().nullable(), schoolNote: z.string().nullable(),
})) });
/** DONE = approve. IN_PROGRESS = something must change, so the note is needed. READY_TO_CHECK = the school has sent its part. */
export const ChecklistChange = z.strictObject({ status: z.enum(["DONE", "IN_PROGRESS", "READY_TO_CHECK"]), note: z.string().trim().max(1000).default("") })
  .refine((c) => c.status !== "IN_PROGRESS" || c.note.length > 0, { message: "Write what should change", path: ["note"] });
