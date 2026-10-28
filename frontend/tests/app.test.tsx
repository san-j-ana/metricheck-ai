// Regression tests for the React #310 crash (pages called as functions) and API URL handling.
// fetch is stubbed with a tiny fake backend here; the real backend is exercised by the backend
// test suite and by the browser end-to-end run described in the README.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import App from "../src/App";
import { normalizeBase } from "../src/api";

const demoScan = {
  id: "abc123", product: "Demo Instant Noodles", source: "demo (simulated OCR)", created: "2026-10-28T10:00:00+00:00", ocr_confidence: 88,
  fields: { mrp: { value: "90.00", source_text: "MRP Rs. 90.00", confidence: 88 } },
  checks: [
    { rule_id: "DEMO-LM-001", rule_version: "demo-1", rule_status: "demo", requirement: "MRP declared", result: "Passed", value: "90.00", evidence: "MRP Rs. 90.00", reason: "ok", category: "ok" },
    { requirement: "Listing vs label: MRP", result: "Needs Human Review", value: "90.00", listing_value: 100, reason: "Potential discrepancy", category: "listing_discrepancy" },
  ],
  summary: { counts: { Passed: 1, Flagged: 0, "Needs Human Review": 1 }, overall: "Needs Human Review" },
  reviews: [], disclaimer: "Not an official government certificate.", listing: { mrp: 100 },
};
const rules = [{ id: "DEMO-LM-001", field: "mrp", title: "MRP declared", version: "demo-1", status: "demo", official_source: null, enabled: true, applies_if_imported: false, builtin: true }];
const health = { status: "ok", storage: "sqlite", ocr_available: true, ocr_detail: "Tesseract 5", rules_write_protected: false, max_upload_mb: 8 };

function fakeFetch(scans: unknown[]) {
  return vi.fn(async (url: string) => {
    const body = url.endsWith("/api/scans") ? scans : url.endsWith("/api/health") ? health : url.endsWith("/api/rules") ? rules : url.endsWith("/api/rules/fields") ? { mrp: "MRP" } : null;
    return new Response(JSON.stringify(body ?? { detail: "Not Found" }), { status: body ? 200 : 404, headers: { "Content-Type": "application/json" } });
  });
}
const NAV = ["Scan Product", "Compliance Results", "Listing Comparison", "Scan History", "Reports", "Human Review", "Rule Management", "Dashboard"];
const HEAD: Record<string, RegExp> = { "Scan Product": /Scan Product/, "Compliance Results": /Demo Instant Noodles|Compliance Results/, "Listing Comparison": /Listing Comparison/, "Scan History": /Scan History/, Reports: /Reports/, "Human Review": /Human Review/, "Rule Management": /Rule Management/, Dashboard: /Dashboard/ };

beforeEach(() => { window.location.hash = ""; window.scrollTo = vi.fn() as unknown as typeof window.scrollTo; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("navigation", () => {
  for (const data of [[], [demoScan]]) {
    it(`switches through all 8 sections twice without a React error (${data.length} scans)`, async () => {
      vi.stubGlobal("fetch", fakeFetch(data));
      const errors: unknown[] = [];
      const spy = vi.spyOn(console, "error").mockImplementation((...a) => { errors.push(a); });
      render(<App />);
      await screen.findByRole("heading", { level: 1, name: "Dashboard" });
      const nav = screen.getByRole("navigation", { name: "Main" });
      for (let round = 0; round < 2; round++) {
        for (const n of NAV) {
          fireEvent.click(within(nav).getByText(n));
          await waitFor(() => expect(screen.getAllByRole("heading", { level: 1 })[0].textContent).toMatch(HEAD[n]));
          await waitFor(() => expect(window.location.hash.startsWith("#" + ({ "Scan Product": "scan", "Compliance Results": "results", "Listing Comparison": "compare", "Scan History": "history", Reports: "reports", "Human Review": "review", "Rule Management": "rules", Dashboard: "dashboard" } as Record<string, string>)[n])).toBe(true));
        }
      }
      spy.mockRestore();
      expect(errors).toEqual([]);
    });
  }

  it("opens a scan from history and keeps it in the URL for refresh", async () => {
    vi.stubGlobal("fetch", fakeFetch([demoScan]));
    render(<App />);
    fireEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByText("Scan History"));
    fireEvent.click(await screen.findByRole("button", { name: "Open" }));
    await screen.findByRole("heading", { level: 1, name: "Demo Instant Noodles" });
    expect(window.location.hash).toBe("#results/abc123");
    cleanup();
    render(<App />); // simulate a page refresh on the same URL
    await screen.findByRole("heading", { level: 1, name: "Demo Instant Noodles" });
  });

  it("shows a load error instead of a misleading 'No scans yet'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>404</html>", { status: 404, statusText: "Not Found" })));
    render(<App />);
    expect(await screen.findByText("Could not load scans")).toBeTruthy();
    expect(screen.queryByText("No scans yet")).toBeNull();
  });
});

describe("normalizeBase", () => {
  it("handles empty, trailing slashes and an accidental /api suffix", () => {
    expect(normalizeBase(undefined)).toBe("");
    expect(normalizeBase(" https://metricheck-ai-y4c6.onrender.com/ ")).toBe("https://metricheck-ai-y4c6.onrender.com");
    expect(normalizeBase("https://metricheck-ai-y4c6.onrender.com//")).toBe("https://metricheck-ai-y4c6.onrender.com");
    expect(normalizeBase("https://metricheck-ai-y4c6.onrender.com/api/")).toBe("https://metricheck-ai-y4c6.onrender.com");
  });
});
