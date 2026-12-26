"use server";
// The office's forms. Each reads a form, calls the API and shows its answer. The API checks everything.
import { branchTimeToUtc, Created, LinkView, parseAud, SETTINGS } from "@lms/shared";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "./actions";
import { api } from "./api";

type F = FormData;
const text = (f: F, name: string) => String(f.get(name) ?? "").trim();
const texts = (f: F, ...names: string[]) => Object.fromEntries(names.map((n) => [n, text(f, n)]));
const orNull = (f: F, name: string) => text(f, name) || null;
/** Ids come back from the browser, so they are checked before they become part of an address. */
const id = (value: string) => z.uuid().parse(value);

async function send(method: "POST" | "PUT" | "DELETE", path: string, body: unknown = {}): Promise<FormState> {
  const result = await api(z.object({}), path, body, method);
  if (!result.ok) return result.status === 401 ? redirect("/login") : { error: result.message };
  refresh();
  return { done: true };
}
async function add(path: string, body: unknown, page: string): Promise<FormState> {
  const result = await api(Created, path, body);
  if (!result.ok) return result.status === 401 ? redirect("/login") : { error: result.message };
  redirect(`${page}/${result.data.id}`);
}

// --- Branches ---
const branch = (f: F) => texts(f, "name", "city", "phone", "email", "address");
export const addBranch = async (_: FormState, f: F) => add("/branches", { ...branch(f), state: text(f, "state"), copyFrom: orNull(f, "copyFrom") }, "/branches");
export const saveBranch = async (b: string, _: FormState, f: F) => send("PUT", `/branches/${id(b)}`, branch(f));
export const setBranchActive = async (b: string, active: boolean) => send("POST", `/branches/${id(b)}/active`, { active });
export const addLearnerRule = async (b: string, _: FormState, f: F) => send("POST", `/branches/${id(b)}/learner-rules`, {
  ...texts(f, "effectiveFrom", "logBookWording"),
  requiredHours: Number(text(f, "requiredHours")), nightHours: Number(text(f, "nightHours")), underAge: Number(text(f, "underAge")),
});

// --- Skills, lesson cards and questions ---
const lines = (f: F, name: string) => text(f, name).split("\n").map((l) => l.trim()).filter(Boolean);
export const addDraftCards = async () => send("POST", "/lesson-cards/starter");
export const addSkill = async (position: number, _: FormState, f: F) => send("POST", "/skills", { name: text(f, "name"), position });
export const saveSkill = async (s: string, _: FormState, f: F) => send("PUT", `/skills/${id(s)}`, { name: text(f, "name"), position: Number(text(f, "position")), active: text(f, "active") === "yes" });
export const saveCard = async (skillId: string, state: string, _: FormState, f: F) => send("POST", "/lesson-cards", { skillId, state, steps: lines(f, "steps"), ...texts(f, "goal", "commonMistake", "safetyCheck", "note") });
export const saveQuestion = async (q: string | null, skillId: string, state: string, _: FormState, f: F) =>
  send(q ? "PUT" : "POST", q ? `/questions/${id(q)}` : "/questions", { skillId, state, wrong: lines(f, "wrong"), ...texts(f, "text", "right", "explanation") });

// --- Checklist ---
export const answerChecklist = async (item: string, status: string, _: FormState, f: F) => send("POST", `/checklist/${id(item)}/status`, { status, note: text(f, "note") });

// --- Students ---
const student = (f: F) => ({
  ...texts(f, "name", "phone", "transmission", "emergencyName", "emergencyPhone", "guardianName", "guardianPhone", "officeNotes"),
  under18: f.has("under18"),
});
export const addStudent = async (_: FormState, f: F) => add("/students", { ...student(f), ...texts(f, "email", "branchId") }, "/students");
export const saveStudent = async (s: string, _: FormState, f: F) => send("PUT", `/students/${id(s)}`, student(f));
export const checkLicence = async (s: string, _: FormState, f: F) => send("POST", `/students/${id(s)}/licence-check`, texts(f, "expiresOn"));
export const setStudentStatus = async (s: string, status: string) => send("POST", `/students/${id(s)}/status`, { status });
export const placeStudent = async (s: string, _: FormState, f: F) => {
  // One list holds "branch" or "branch:instructor", so the two always belong together.
  const [branchId, instructorId = null] = text(f, "place").split(":");
  return send("PUT", `/students/${id(s)}/placement`, { branchId, instructorId });
};
export const addAddress = async (s: string, _: FormState, f: F) => send("POST", `/students/${id(s)}/addresses`, texts(f, "label", "street", "suburb", "postcode"));
export const removeAddress = async (s: string, a: string) => send("DELETE", `/students/${id(s)}/addresses/${id(a)}`);

// --- Instructors ---
const instructor = (f: F) => ({
  ...texts(f, "name", "phone", "licenceNumber", "licenceExpiresOn", "bio"),
  languages: text(f, "languages").split(",").map((l) => l.trim()).filter(Boolean),
  maxActiveStudents: text(f, "maxActiveStudents") ? Number(text(f, "maxActiveStudents")) : null,
});
/** Pairs of start and end times. An empty pair is left out. */
const ranges = (f: F, name: string) => {
  const ends = f.getAll(`${name}-end`).map(String);
  return f.getAll(`${name}-start`).map((start, i) => ({ startTime: String(start), endTime: ends[i] ?? "" })).filter((r) => r.startTime || r.endTime);
};
const period = (f: F) => texts(f, "fromDate", "fromTime", "toDate", "toTime", "reason");
export const addInstructor = async (_: FormState, f: F) => add("/instructors", { ...instructor(f), ...texts(f, "email", "branchId") }, "/instructors");
export const saveInstructor = async (i: string, _: FormState, f: F) => send("PUT", `/instructors/${id(i)}`, instructor(f));
export const setInstructorActive = async (i: string, active: boolean) => send("POST", `/instructors/${id(i)}/active`, { active });
export const moveStudents = async (i: string, _: FormState, f: F) => send("POST", `/instructors/${id(i)}/move-students`, texts(f, "toInstructorId"));
export const saveHours = async (i: string, _: FormState, f: F) => send("PUT", `/instructors/${id(i)}/hours`, {
  days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, ranges: ranges(f, `d${weekday}`) })),
});
export const saveDay = async (i: string, _: FormState, f: F) => {
  const date = z.iso.date().safeParse(text(f, "date"));
  if (!date.success) return { error: "Choose a date" };
  const list = ranges(f, "day"), off = f.has("off");
  if (!off && list.length === 0) return { error: "Enter the hours, or tick “Not working”" };
  return send("PUT", `/instructors/${id(i)}/days/${date.data}`, { ranges: off ? [] : list });
};
export const clearDay = async (i: string, date: string) => send("PUT", `/instructors/${id(i)}/days/${z.iso.date().parse(date)}`, { ranges: null });
export const addTimeOff = async (i: string, _: FormState, f: F) => send("POST", `/instructors/${id(i)}/time-off`, period(f));
export const removeTimeOff = async (i: string, t: string) => send("DELETE", `/instructors/${id(i)}/time-off/${id(t)}`);
export const saveAreas = async (i: string, _: FormState, f: F) => {
  const lines = text(f, "areas").split("\n").map((l) => l.trim()).filter(Boolean);
  const areas = lines.map((l) => /^(.+?),?\s+(\d{4})$/.exec(l)).map((m) => m && { suburb: m[1], postcode: m[2] });
  const wrong = areas.indexOf(null);
  if (wrong >= 0) return { error: `Write a suburb and a postcode, such as “Morley 6062”. Check: ${lines[wrong]}` };
  return send("PUT", `/instructors/${id(i)}/areas`, { areas });
};

// --- Cars ---
const car = (f: F) => ({
  ...texts(f, "name", "registration", "transmission"), active: f.has("active"),
  registrationExpiresOn: orNull(f, "registrationExpiresOn"), insuranceExpiresOn: orNull(f, "insuranceExpiresOn"),
});
export const addCar = async (i: string, _: FormState, f: F) => send("POST", "/vehicles", { ...car(f), instructorId: id(i) });
export const saveCar = async (c: string, _: FormState, f: F) => send("PUT", `/vehicles/${id(c)}`, car(f));
export const addCarTimeOff = async (c: string, _: FormState, f: F) => send("POST", `/vehicles/${id(c)}/time-off`, period(f));

// --- Packages ---
const cents = (f: F) => {
  try { return parseAud(text(f, "price")); } catch { return null; }
};
const product = (f: F, isPackage: boolean) => ({
  ...texts(f, "name", "description"), priceCents: cents(f), minutes: isPackage ? Number(text(f, "minutes")) : null,
  expiryDays: text(f, "expiryDays") ? Number(text(f, "expiryDays")) : null, needsInstructor: f.has("needsInstructor"), visible: f.has("visible"),
});
const NO_PRICE = { error: "Write the price in dollars, such as 500 or 49.50" };
export const addProduct = async (_: FormState, f: F) => {
  const type = text(f, "type");
  return cents(f) === null ? NO_PRICE : send("POST", "/products", { ...product(f, type === "PACKAGE"), type, branchId: text(f, "branchId") });
};
export const saveProduct = async (p: string, isPackage: boolean, _: FormState, f: F) =>
  cents(f) === null ? NO_PRICE : send("PUT", `/products/${id(p)}`, product(f, isPackage));

// --- Announcements, website and help ---
export const announce = async (_: FormState, f: F) => send("POST", "/announcements", { ...texts(f, "id", "title", "body"), branchId: orNull(f, "branchId") });
export const saveWebsite = async (b: string, _: FormState, f: F) => send("PUT", `/branches/${id(b)}/website`, {
  hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, open: text(f, `open${weekday}`), close: text(f, `close${weekday}`) })).filter((d) => d.open || d.close), areas: lines(f, "areas"),
});
export const saveWebsiteTeam = async (_: FormState, f: F) => send("PUT", "/website/team", { instructorIds: f.getAll("team").map(String) });
export const allowSupport = async (_: FormState, f: F) => send("POST", "/support", { ...texts(f, "adminId", "reason"), hours: Number(text(f, "hours")) });
export const endSupport = async (s: string) => send("POST", "/support/end", { id: id(s) });

// --- Business details, cards and refunds ---
export const saveBusiness = async (_: FormState, f: F) => send("PUT", "/business", { ...texts(f, "abn", "invoicePrefix"), gstRegisteredFrom: orNull(f, "gstRegisteredFrom") });
export const switchCards = async (on: boolean) => send("PUT", "/cards", { on });
export const connectCards = async (): Promise<FormState> => {
  const result = await api(LinkView, "/cards/connect", {});
  if (!result.ok) return result.status === 401 ? redirect("/login") : { error: result.message };
  redirect(result.data.url);
};
export const refundPayment = async (p: string, studentId: string, minutes: number, _: FormState, f: F): Promise<FormState> => {
  const amountCents = cents(f);
  if (amountCents === null) return NO_PRICE;
  const result = await api(z.object({}), `/payments/${id(p)}/refund`, { ...texts(f, "id", "reason"), amountCents, minutes });
  if (!result.ok) return result.status === 401 ? redirect("/login") : { error: result.message };
  redirect(studentId ? `/students/${id(studentId)}` : "/students");
};

// --- Sales and credit ---
export const sell = async (studentId: string, _: FormState, f: F) => {
  const [productId, price] = text(f, "product").split(":"); // the price that was on the screen
  return send("POST", "/payments/manual", { ...texts(f, "id", "method", "paidOn"), studentId, productId, priceCents: Number(price) });
};
export const adjustCredit = async (studentId: string, _: FormState, f: F) =>
  send("POST", "/credits/adjust", { ...texts(f, "id", "reason"), studentId, minutes: Number(text(f, "minutes")) });
export const payFee = async (fee: string, _: FormState, f: F) => send("POST", `/late-fees/${id(fee)}/pay`, texts(f, "method", "paidOn"));
export const waiveFee = async (fee: string, _: FormState, f: F) => send("POST", `/late-fees/${id(fee)}/waive`, texts(f, "reason"));
export const bookTest = async (order: string, timeZone: string, _: FormState, f: F) => {
  const startsAt = branchTimeToUtc(text(f, "date"), text(f, "time"), timeZone)?.toISOString();
  if (!startsAt) return { error: "The clock skips this time when daylight saving starts" };
  return send("POST", `/orders/${id(order)}/booking`, { startsAt, minutes: Number(text(f, "minutes")), testCentre: text(f, "testCentre"), overrideReason: orNull(f, "overrideReason") });
};
export const setOrder = async (order: string, status: string, _: FormState, f: F) => send("PUT", `/orders/${id(order)}/status`, { status, reason: orNull(f, "reason") });

// --- Lessons ---
export const bookLesson = async (studentId: string, pickupId: string | null, _: FormState, f: F) => {
  const result = await add("/bookings", { studentId, pickupId, startsAt: text(f, "startsAt"), overrideReason: orNull(f, "overrideReason") }, "/bookings");
  refresh(); // the free times have changed
  return result;
};
/** `expected` is the result shown on the screen. Sick or emergency makes any change free. */
const changeOf = (f: F, by: string, expected: string) => ({ by, reason: orNull(f, "reason"), excuse: f.has("excuse"), expected: f.has("excuse") ? "FREE" : expected });
export const moveLesson = async (booking: string, by: string, expected: string, pickupId: string | null, _: FormState, f: F) => {
  const result = await add(`/bookings/${id(booking)}/move`, { ...changeOf(f, by, expected), pickupId, startsAt: text(f, "startsAt"), overrideReason: orNull(f, "overrideReason") }, "/bookings");
  refresh();
  return result;
};
export const cancelLesson = async (booking: string, by: string, expected: string, _: FormState, f: F) => send("POST", `/bookings/${id(booking)}/cancel`, changeOf(f, by, expected));
export const lessonNoShow = async (booking: string) => send("POST", `/bookings/${id(booking)}/no-show`);
export const lessonDone = async (booking: string, _: FormState, f: F) => send("POST", `/bookings/${id(booking)}/complete`, { lostMinutes: Number(text(f, "lostMinutes") || 0) });

export const approveLesson = async (booking: string) => send("POST", `/bookings/${id(booking)}/approve`);

// --- Settings and policies ---
export const saveSettings = async (branchId: string | null, _: FormState, f: F) => {
  const values: Record<string, unknown> = {};
  for (const name of Object.keys(SETTINGS)) {
    const value = text(f, name);
    if (branchId && !f.has(`own-${name}`)) values[name] = null; // follows the whole school
    else if (name === "lateChoice") values[name] = value;
    else if (name === "approveBookings") values[name] = value === "yes";
    else if (name === "lateFeeCents") {
      try { values[name] = value ? parseAud(value) : null; } catch { return { error: "Write the late fee in dollars, such as 25 or 25.50" }; }
    } else values[name] = Number(value);
  }
  return send("PUT", "/settings", { branchId, values });
};
export const publishPolicy = async (_: FormState, f: F) => send("POST", "/policies", { ...texts(f, "type", "body"), branchId: orNull(f, "branchId") });

// --- The service portal ---
export const askTopsolves = async (feature: string | null, _: FormState, f: F) => send("POST", "/service/requests", { feature, message: text(f, "message") });
export const allowHelp = async (_: FormState, f: F) => send("POST", "/service/help", { reason: text(f, "reason") });
export const stopHelp = async () => send("POST", "/service/help/end", {});
