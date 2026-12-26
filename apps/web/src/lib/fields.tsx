// Fields used on more than one screen.
import type { Branch, InstructorDetail, StudentDetail, Vehicle } from "@lms/shared";
import type { ReactNode } from "react";
import { Badge, type Tone } from "./frame";
import type { z } from "zod";

export function Field(p: { label: string; name: string; value?: string | number | null; type?: string; optional?: boolean; hint?: string; max?: number }) {
  return (
    <label>{p.label}{p.optional && <span className="soft"> (optional)</span>}
      <input name={p.name} type={p.type ?? "text"} defaultValue={p.value ?? ""} required={!p.optional} maxLength={p.max} />
      {p.hint && <span className="soft">{p.hint}</span>}
    </label>
  );
}
export function Select({ label, name, value, children }: { label: string; name: string; value?: string; children: ReactNode }) {
  return <label>{label}<select name={name} defaultValue={value}>{children}</select></label>;
}
export const Transmission = ({ value }: { value?: string }) => (
  <Select label="Gearbox" name="transmission" value={value}><option value="AUTOMATIC">Automatic</option><option value="MANUAL">Manual</option></Select>
);

export function Times({ name, ranges, rows }: { name: string; ranges: { startTime: string; endTime: string }[]; rows: number }) {
  return Array.from({ length: Math.max(rows, ranges.length) }, (_, i) => (
    <div className="times" key={i}>
      <input type="time" name={`${name}-start`} defaultValue={ranges[i]?.startTime} aria-label="Start" /> to
      <input type="time" name={`${name}-end`} defaultValue={ranges[i]?.endTime} aria-label="End" />
    </div>
  ));
}
export const Period = () => (
  <div className="grid">
    <Field label="From" name="fromDate" type="date" /><Field label="Time" name="fromTime" type="time" />
    <Field label="Until" name="toDate" type="date" /><Field label="Time" name="toTime" type="time" />
    <Field label="Reason" name="reason" optional max={200} />
  </div>
);

export const StudentFields = ({ s }: { s?: StudentDetail }) => (
  <>
    <div className="grid">
      <Field label="Name" name="name" value={s?.name} max={100} /><Field label="Phone" name="phone" type="tel" value={s?.phone} />
      <Transmission value={s?.transmission} />
      <Field label="Emergency contact" name="emergencyName" value={s?.emergencyName} optional /><Field label="Their phone" name="emergencyPhone" type="tel" value={s?.emergencyPhone} optional />
    </div>
    <label><input type="checkbox" name="under18" defaultChecked={!!s?.guardianName} />Under 18 (needs a parent or guardian)</label>
    <div className="grid">
      <Field label="Parent or guardian" name="guardianName" value={s?.guardianName} optional /><Field label="Their phone" name="guardianPhone" type="tel" value={s?.guardianPhone} optional />
    </div>
    <label>Office notes <span className="soft">(only owners see these)</span><textarea name="officeNotes" rows={3} maxLength={2000} defaultValue={s?.officeNotes ?? ""} /></label>
  </>
);
export const InstructorFields = ({ i }: { i?: InstructorDetail }) => (
  <>
    <div className="grid">
      <Field label="Name" name="name" value={i?.name} max={100} /><Field label="Phone" name="phone" type="tel" value={i?.phone} />
      <Field label="Instructor licence number" name="licenceNumber" value={i?.licenceNumber} max={40} /><Field label="Licence ends" name="licenceExpiresOn" type="date" value={i?.licenceExpiresOn} />
      <Field label="Languages" name="languages" value={i?.languages.join(", ")} optional hint="Separate with commas" />
      <Field label="Most active students" name="maxActiveStudents" type="number" value={i?.maxActiveStudents} optional hint="Empty: the branch's usual number" />
    </div>
    <label>About <span className="soft">(optional, shown to students)</span><textarea name="bio" rows={3} maxLength={1000} defaultValue={i?.bio ?? ""} /></label>
  </>
);
export const BranchFields = ({ b }: { b?: z.output<typeof Branch> }) => (
  <div className="grid">
    <Field label="Name" name="name" value={b?.name} max={60} /><Field label="City" name="city" value={b?.city} max={60} />
    <Field label="Phone" name="phone" type="tel" value={b?.phone} optional /><Field label="Email" name="email" type="email" value={b?.email} optional />
    <Field label="Address" name="address" value={b?.address} optional max={200} />
  </div>
);
export const CarFields = ({ c }: { c?: z.output<typeof Vehicle> }) => (
  <>
    <div className="grid">
      <Field label="Car" name="name" value={c?.name} max={60} hint="Such as Toyota Yaris" /><Field label="Number plate" name="registration" value={c?.registration} max={12} />
      <Transmission value={c?.transmission} />
      <Field label="Registration ends" name="registrationExpiresOn" type="date" value={c?.registrationExpiresOn} optional />
      <Field label="Insurance ends" name="insuranceExpiresOn" type="date" value={c?.insuranceExpiresOn} optional />
    </div>
    <label><input type="checkbox" name="active" defaultChecked={c?.active ?? true} />In use</label>
  </>
);

const STUDENT_TONE: Record<string, Tone> = { PENDING: "warn", ACTIVE: "good", ON_HOLD: "warn", PASSED: "good", LEFT: "plain" };
export const StudentBadge = ({ status }: { status: string }) => <Badge tone={STUDENT_TONE[status] ?? "plain"}>{STATUS[status]}</Badge>;
export const STATUS: Record<string, string> = { PENDING: "Waiting for approval", ACTIVE: "Active", ON_HOLD: "On hold", PASSED: "Passed", LEFT: "Left" };
/** "2027-03-10" as "10 Mar 2027". It is a date, not a moment, so no time zone may move it. */
export const showDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-AU", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
export const showTime = (iso: string, timeZone: string) => new Date(iso).toLocaleString("en-AU", { timeZone, dateStyle: "medium", timeStyle: "short" });
