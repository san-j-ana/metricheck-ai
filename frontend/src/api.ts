export type Check = { rule_id?: string; rule_version?: string; rule_status?: string; official_source?: string | null; requirement: string; result: string; value?: string | null; listing_value?: string | number; evidence?: string | null; reason: string; category: string };
export type Field = { value: string; source_text: string; confidence: number | null };
export type Review = { check: string; decision: string; note: string; at: string };
export type Listing = { mrp?: number; net_quantity?: { value: number; unit: string } } | null;
export type Scan = { id: string; product: string; source: string; created: string; ocr_confidence: number | null; fields: Record<string, Field>; checks: Check[]; summary: { counts: Record<string, number>; overall: string }; reviews: Review[]; disclaimer: string; extracted_text?: string; listing?: Listing; listing_url?: string | null; imported?: boolean; category?: string };
export type Rule = { id: string; field: string; title: string; version: string; status: string; official_source: string | null; enabled: boolean; applies_if_imported: boolean; builtin: boolean };
export type Health = { status: string; storage: string; ocr_available: boolean; ocr_detail: string; rules_write_protected: boolean; max_upload_mb: number };
export const PASSED = "Passed", FLAGGED = "Flagged", REVIEW = "Needs Human Review";
export const LISTING_CATS = ["listing_discrepancy", "listing_not_comparable"];
export const checkKey = (c: Check) => c.rule_id ?? c.requirement;

/** Normalises the configured backend URL: trims, drops trailing slashes and an accidental trailing "/api". */
export function normalizeBase(raw: string | undefined): string {
  return (raw ?? "").trim().replace(/\/+$/, "").replace(/\/api$/, "");
}
// Set VITE_API_BASE_URL (e.g. https://your-api.onrender.com) at BUILD time (Vercel env var).
// Empty = same origin, which only works with the Vite dev/preview proxy on your own machine.
export const API_BASE = normalizeBase(import.meta.env.VITE_API_BASE_URL);

async function errorMessage(r: Response): Promise<string> {
  let m = `${r.status} ${r.statusText}`.trim();
  try {
    const b = await r.json();
    if (typeof b.detail === "string") m = b.detail;
    else if (Array.isArray(b.detail)) m = b.detail.map((d: { msg?: string }) => d.msg).join("; ");
  } catch { /* body was not JSON */ }
  if (r.status === 404 && !API_BASE && m.startsWith("404")) m = "API not found (404). The frontend was built without VITE_API_BASE_URL, so it is calling its own domain instead of the backend.";
  return m;
}

export async function apiRaw(url: string, init?: RequestInit): Promise<Response> {
  let r: Response;
  try { r = await fetch(API_BASE + url, init); } catch { throw new Error("Cannot reach the API. The server may be waking up (free hosting sleeps); wait 30-60 seconds and retry."); }
  if (!r.ok) throw new Error(await errorMessage(r));
  return r;
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await apiRaw(url, init);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

export const json = (method: string, body: unknown, headers: Record<string, string> = {}): RequestInit =>
  ({ method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

/** Downloads a file from the API. Throws (so the UI can show the error) instead of saving an error page as a "report". */
export async function download(url: string, fallbackName: string): Promise<string> {
  const r = await apiRaw(url);
  const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
  const blob = await r.blob();
  if (!blob.size) throw new Error("The server returned an empty report.");
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
  return name;
}
