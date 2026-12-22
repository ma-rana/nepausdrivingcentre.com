import { ExportFile } from "@lms/shared";
import { api, thisSchool } from "../../../lib/api";

/** Only a form on this same address may start a download: it leaves a trace in the owner's name. */
export async function POST(req: Request) {
  const origin = req.headers.get("origin"), { host } = await thisSchool();
  if (!origin || new URL(origin).hostname !== host) return new Response("Not allowed", { status: 403 });
  const form = await req.formData(), text = (name: string) => String(form.get(name) ?? "");
  const file = await api(ExportFile, "/exports", { what: text("what"), from: text("from"), to: text("to"), ...(text("branchId") ? { branchId: text("branchId") } : {}) });
  if (!file.ok) return new Response(file.message, { status: file.status });
  return new Response(file.data.csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${file.data.name}"`, "cache-control": "private, no-store" } });
}
