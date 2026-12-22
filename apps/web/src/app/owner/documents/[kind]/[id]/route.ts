import { DocumentLink } from "@lms/shared";
import { api } from "../../../../../lib/api";

/** The browser gets the PDF from the portal's own address and never sees the API's link. */
export async function GET(_: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params, link = await api(DocumentLink, "/documents", { kind: kind.toUpperCase(), id });
  if (!link.ok) return new Response(link.status === 401 ? "Please log in again" : "Not found", { status: link.status === 401 ? 401 : 404 });
  const res = await fetch(`${process.env.API_URL}${link.data.path}`, { cache: "no-store", signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok) return new Response("Please try again", { status: 502 });
  return new Response(res.body, { headers: { "content-type": "application/pdf", "content-disposition": res.headers.get("content-disposition") ?? "inline", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
