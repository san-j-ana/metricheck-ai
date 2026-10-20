export type Check = { rule_id?: string; rule_version?: string; rule_status?: string; requirement: string; result: string; value?: string | null; listing_value?: string | number; evidence?: string | null; reason: string; category: string };
export type Field = { value: string; source_text: string; confidence: number | null };
export type Review = { check: string; decision: string; note: string; at: string };
export type Scan = { id: string; product: string; source: string; created: string; ocr_confidence: number | null; fields: Record<string, Field>; checks: Check[]; summary: { counts: Record<string, number>; overall: string }; reviews: Review[]; disclaimer: string; extracted_text?: string };
export type Rule = { id: string; field: string; title: string; version: string; status: string; official_source: string | null };
export const PASSED = "Passed", FLAGGED = "Flagged", REVIEW = "Needs Human Review";
// Set VITE_API_BASE (e.g. https://your-api.onrender.com) at build time. Empty = same origin / Vite proxy.
export const API_BASE = ((import.meta as unknown as { env: Record<string, string> }).env.VITE_API_BASE || "").replace(/\/$/, "");
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try { r = await fetch(API_BASE + url, init); } catch { throw new Error("Cannot reach the API. The server may be waking up (free hosting sleeps); wait 30-60 seconds and retry."); }
  if (!r.ok) { let m = r.statusText; try { const b = await r.json(); m = typeof b.detail === "string" ? b.detail : m; } catch { /* ignore */ } throw new Error(m); }
  return r.json() as Promise<T>;
}
