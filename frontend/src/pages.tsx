import { useState, DragEvent } from "react";
import { api, Scan, Rule, PASSED, FLAGGED, REVIEW } from "./api";
import { Status, Mode, Empty, Card, fmt, Bars, csvLink } from "./ui";
type Nav = (p: string, id?: string) => void;
type P = { scans: Scan[]; sel: Scan | null; go: Nav; reload: () => Promise<void>; setSel: (s: Scan) => void; query: string };
const CATS: Record<string, string> = { missing_or_unreadable: "Missing or unreadable", invalid_or_inconsistent: "Invalid or inconsistent", listing_discrepancy: "Listing vs label", cannot_complete: "Cannot complete automatically" };

export function Dashboard({ scans, go, reload }: P) {
  const checks = scans.flatMap(s => s.checks);
  const days: Record<string, number> = {}; scans.forEach(s => { const d = s.created.slice(0, 10); days[d] = (days[d] || 0) + 1; });
  const cats: Record<string, number> = {}; checks.filter(c => c.category !== "ok").forEach(c => { cats[CATS[c.category] || c.category] = (cats[CATS[c.category] || c.category] || 0) + 1; });
  const loadDemo = async () => { for (const id of ["demo-pass", "demo-missing", "demo-mismatch"]) await api("/api/demo/scan/" + id, { method: "POST" }); await reload(); };
  const stats: [string, number][] = [["Products scanned", scans.length], ["Passed checks", checks.filter(c => c.result === PASSED).length], ["Products flagged", scans.filter(s => s.summary.overall === FLAGGED).length], ["Awaiting human review", scans.filter(s => s.summary.overall === REVIEW).length]];
  return <>
    <div className="head"><div><h1>Dashboard</h1><p className="muted">Figures come from scans in this server session only. Nothing is pre-seeded.</p></div><button className="btn" onClick={() => go("scan")}>Scan New Product</button></div>
    <div className="stats">{stats.map(([k, v]) => <div className="stat" key={k}><b>{v}</b><span>{k}</span></div>)}</div>
    {!scans.length ? <Empty title="No scans yet"><p>Run a sample scan to populate the dashboard with demonstration data.</p><button className="btn" onClick={loadDemo}>Load 3 demo scans</button></Empty> : <>
      <div className="grid2"><Card title="Scan activity by day">{<Bars data={Object.entries(days)} />}</Card><Card title="Issues by category">{Object.keys(cats).length ? <Bars data={Object.entries(cats)} /> : <p className="muted">No issues recorded.</p>}</Card></div>
      <Card title="Recent scans" wide><ScanTable scans={[...scans].reverse().slice(0, 5)} go={go} /></Card></>}</>;
}
export function ScanTable({ scans, go }: { scans: Scan[]; go: Nav }) {
  return <div className="tw"><table><thead><tr><th>Product</th><th>Date</th><th>Status</th><th>Passed</th><th>Flagged</th><th>Review</th><th>Data</th><th></th></tr></thead><tbody>
    {scans.map(s => <tr key={s.id}><td>{s.product}</td><td>{fmt(s.created)}</td><td><Status s={s.summary.overall} /></td><td>{s.summary.counts[PASSED]}</td><td>{s.summary.counts[FLAGGED]}</td><td>{s.summary.counts[REVIEW]}</td><td><Mode source={s.source} /></td><td><button className="btn sm" onClick={() => go("results", s.id)}>Open</button></td></tr>)}</tbody></table></div>;
}
export function ScanPage({ go, reload, setSel }: P) {
  const [file, setFile] = useState<File | null>(null), [url, setUrl] = useState<string | null>(null), [busy, setBusy] = useState(""), [err, setErr] = useState(""), [drag, setDrag] = useState(false);
  const [f, setF] = useState({ product_name: "", category: "food", listing_url: "", listing_mrp: "", listing_qty: "", listing_unit: "g" });
  const pick = (x?: File) => { if (x) { setFile(x); setUrl(URL.createObjectURL(x)); setErr(""); } };
  const done = async (s: Scan) => { setSel(s); await reload(); go("results", s.id); };
  const submit = async () => {
    if (!file) return setErr("Choose a JPG or PNG label image first."); if (!f.product_name.trim()) return setErr("Enter a product name.");
    setBusy("Uploading and running OCR…"); setErr("");
    const fd = new FormData(); fd.append("file", file); Object.entries(f).forEach(([k, v]) => v !== "" && fd.append(k, v));
    try { await done(await api<Scan>("/api/scan", { method: "POST", body: fd })); } catch (e) { setErr((e as Error).message + " You can still use a sample product on the right."); } finally { setBusy(""); }
  };
  const sample = async (id: string) => { setBusy("Running simulated demo scan…"); setErr(""); try { await done(await api<Scan>("/api/demo/scan/" + id, { method: "POST" })); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); } };
  const drop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); };
  const inp = (k: keyof typeof f, label: string, type = "text") => <label>{label}<input type={type} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>;
  return <><div className="head"><h1>Scan Product</h1></div><div className="grid2">
    <Card title="Upload a label image"><div className="muted">Uploads use <Mode source="real" /> and need Tesseract installed on the server.</div>
      <label className={`drop${drag ? " on" : ""}`} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={drop}>
        {url ? <img src={url} alt="Label preview" /> : <span>Drag a JPG or PNG here, or click to browse</span>}
        <input type="file" accept="image/jpeg,image/png" onChange={e => pick(e.target.files?.[0])} /></label>
      <div className="form">{inp("product_name", "Product name")}<label>Category<select value={f.category} onChange={e => setF({ ...f, category: e.target.value })}><option value="food">Packaged food</option><option value="other">Other packaged commodity</option></select></label>
        {inp("listing_url", "Listing URL (optional, not fetched)", "url")}{inp("listing_mrp", "Listing MRP (₹)", "number")}{inp("listing_qty", "Listing net quantity", "number")}
        <label>Unit<select value={f.listing_unit} onChange={e => setF({ ...f, listing_unit: e.target.value })}>{["g", "kg", "ml", "l"].map(u => <option key={u}>{u}</option>)}</select></label></div>
      {err && <p role="alert" className="err">{err}</p>}
      <button className="btn" disabled={!!busy} onClick={submit}>{busy || "Scan Product"}</button></Card>
    <Card title="Or use a sample product"><div className="muted">Label text is <Mode source="demo" />, not produced by OCR. Samples are illustrative, not real products.</div>
      {[["demo-pass", "Demo Oat Biscuits", "All demo checks pass"], ["demo-missing", "Demo Masala Mix", "Consumer-care declaration not detected"], ["demo-mismatch", "Demo Instant Noodles", "Listing differs from label"]].map(([id, n, d]) =>
        <button key={id} className="sample" disabled={!!busy} onClick={() => sample(id)}><b>{n}</b><span>{d}</span></button>)}
      {busy && <p className="muted" role="status">{busy}</p>}</Card></div></>;
}
export function Results({ sel, go }: P) {
  const [flt, setFlt] = useState("All");
  if (!sel) return <><div className="head"><h1>Compliance Results</h1></div><Empty title="No scan selected"><button className="btn" onClick={() => go("scan")}>Scan a product</button></Empty></>;
  const rows = sel.checks.filter(c => flt === "All" || c.result === flt);
  return <><div className="head"><div><h1>{sel.product}</h1><p className="muted">Scanned {fmt(sel.created)} <Mode source={sel.source} /> OCR confidence: {sel.ocr_confidence?.toFixed(0) ?? "n/a"}</p></div><div className="row"><Status s={sel.summary.overall} />{csvLink(sel)}<button className="btn ghost" onClick={() => go("reports", sel.id)}>Report preview</button></div></div>
    <p className="note">Rules marked “demo” are illustrative and are not verified legal requirements. A missing or uncertain field is a review trigger, not proof of non-compliance.</p>
    <Card title="Extracted fields (read-only in this prototype)"><div className="tw"><table><thead><tr><th>Field</th><th>Value</th><th>Source text</th></tr></thead><tbody>{Object.entries(sel.fields).map(([k, v]) => <tr key={k}><td>{k.replace(/_/g, " ")}</td><td>{v.value}</td><td className="muted">{v.source_text}</td></tr>)}</tbody></table></div></Card>
    <Card title="Checks" wide><div className="row" role="group" aria-label="Filter by status">{["All", PASSED, FLAGGED, REVIEW].map(x => <button key={x} className={`btn sm ${flt === x ? "" : "ghost"}`} onClick={() => setFlt(x)}>{x}</button>)}</div>
      {rows.length ? <div className="tw"><table><thead><tr><th>Requirement</th><th>Value</th><th>Result</th><th>Reason and evidence</th><th>Rule</th></tr></thead><tbody>{rows.map((c, i) => <tr key={i}><td>{c.requirement}</td><td>{c.value ?? "–"}</td><td><Status s={c.result} /></td><td>{c.reason}{c.evidence && <div className="muted">Evidence: {c.evidence}</div>}</td><td>{c.rule_id ? `${c.rule_id} v${c.rule_version} (${c.rule_status} rule, no official source)` : "Listing comparison"}</td></tr>)}</tbody></table></div> : <p className="muted">No checks match this filter.</p>}</Card></>;
}
export function Compare({ sel, scans, go, setSel }: P) {
  const demo = scans.find(s => s.product === "Demo Instant Noodles");
  const s = sel && sel.checks.some(c => c.category === "listing_discrepancy") ? sel : demo ?? sel;
  const run = async () => { setSel(await api<Scan>("/api/demo/scan/demo-mismatch", { method: "POST" })); };
  return <><div className="head"><h1>Listing Comparison</h1></div>
    <p className="note">A discrepancy is a review trigger, not a confirmed violation. Differences can come from product variants, old images, packaging updates or OCR errors. Marketplaces are never scraped; listing values are typed in or come from a sample.</p>
    {!s ? <Empty title="No comparison available"><p>Run the hypothetical mismatch sample (illustrative, not a real product).</p><button className="btn" onClick={run}>Run demo mismatch</button></Empty> : <>
      <Card title={`${s.product} (${s.source.startsWith("demo") ? "hypothetical demo data" : "real OCR"})`}><div className="tw"><table><thead><tr><th>Item</th><th>Listing</th><th>Label</th><th>Result</th></tr></thead><tbody>
        {s.checks.filter(c => c.category === "listing_discrepancy").map((c, i) => <tr key={i}><td>{c.requirement.replace("Listing vs label: ", "")}</td><td>{c.listing_value}</td><td>{c.value}</td><td><Status s={c.result} /><div className="muted">Potential discrepancy, review required</div></td></tr>)}</tbody></table></div>
        {!s.checks.some(c => c.category === "listing_discrepancy") && <p className="muted">No listing discrepancies detected (or no listing values were entered).</p>}
        <button className="btn" onClick={() => go("review", s.id)}>Send to Human Review</button></Card></>}</>;
}
export function History({ scans, go, query }: P) {
  const [q, setQ] = useState(query), [st, setSt] = useState("All");
  const rows = [...scans].reverse().filter(s => (st === "All" || s.summary.overall === st) && s.product.toLowerCase().includes((q || query).toLowerCase()));
  return <><div className="head"><h1>Scan History</h1></div><div className="row"><input aria-label="Search scans" placeholder="Search product name" value={q} onChange={e => setQ(e.target.value)} />
    <select aria-label="Status filter" value={st} onChange={e => setSt(e.target.value)}>{["All", PASSED, FLAGGED, REVIEW].map(x => <option key={x}>{x}</option>)}</select></div>
    {rows.length ? <Card wide><ScanTable scans={rows} go={go} /></Card> : <Empty title="No scans found"><p>Scans exist only for this server session. Run one from Scan Product.</p></Empty>}</>;
}
export function Reports({ sel, scans, go }: P) {
  const s = sel ?? scans[scans.length - 1];
  if (!s) return <><div className="head"><h1>Reports</h1></div><Empty title="No reports yet"><button className="btn" onClick={() => go("scan")}>Scan a product</button></Empty></>;
  return <><div className="head"><h1>Reports</h1>{csvLink(s)}</div><article className="paper"><header><h2>Compliance screening report</h2><p>{s.product} · {fmt(s.created)} · <Mode source={s.source} /></p></header>
    <p>Passed {s.summary.counts[PASSED]} · Flagged {s.summary.counts[FLAGGED]} · Unresolved {s.summary.counts[REVIEW]} · Overall: <Status s={s.summary.overall} /></p>
    <ul>{s.checks.map((c, i) => <li key={i}><b>{c.requirement}</b>: <Status s={c.result} /> {c.reason}</li>)}</ul>
    <h4>Reviewer notes</h4>{s.reviews.length ? <ul>{s.reviews.map((r, i) => <li key={i}>{r.decision}: {r.note || "(no note)"} ({fmt(r.at)})</li>)}</ul> : <p className="muted">None recorded.</p>}
    <footer>{s.disclaimer} Rules are demo rules, not verified legal requirements. PDF export is not implemented; use CSV.</footer></article></>;
}
export function ReviewPage({ scans, sel, reload }: P) {
  const items = scans.flatMap(s => s.checks.filter(c => c.result !== PASSED).map(c => ({ s, c, k: c.rule_id ?? c.requirement })));
  const [cur, setCur] = useState<string>(sel && items.find(i => i.s.id === sel.id) ? sel.id + items.find(i => i.s.id === sel.id)!.k : "");
  const [dec, setDec] = useState("accept"), [note, setNote] = useState(""), [msg, setMsg] = useState("");
  const it = items.find(i => i.s.id + i.k === cur);
  const save = async () => { if (!it) return; try { await api(`/api/scans/${it.s.id}/reviews`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ check: it.k, decision: dec, note }) }); await reload(); setNote(""); setMsg("Review saved to the server (in-memory; lost on restart)."); } catch (e) { setMsg((e as Error).message); } };
  return <><div className="head"><h1>Human Review</h1></div>
    {!items.length ? <Empty title="Nothing to review"><p>Flagged and uncertain checks appear here after a scan.</p></Empty> : <div className="grid2"><Card title="Queue">{items.map(i => <button key={i.s.id + i.k} className={`sample${cur === i.s.id + i.k ? " on" : ""}`} onClick={() => { setCur(i.s.id + i.k); setMsg(""); }}><b>{i.s.product}</b><span>{i.c.requirement} · {i.c.result}</span></button>)}</Card>
      <Card title="Decision">{it ? <><p><Status s={it.c.result} /> {it.c.reason}</p>{it.c.evidence && <p className="muted">Evidence: {it.c.evidence}</p>}
        <label>Decision<select value={dec} onChange={e => setDec(e.target.value)}><option value="accept">Accept finding</option><option value="dismiss">Dismiss finding</option><option value="modify">Modify finding</option><option value="needs_evidence">Needs further evidence</option></select></label>
        <label>Reviewer note<textarea rows={4} value={note} onChange={e => setNote(e.target.value)} /></label><button className="btn" onClick={save}>Save review</button>
        <p className="note">Prototype: decisions are stored in server memory with an audit entry. There is no login, so reviewer identity is not recorded. Nothing is filed with any authority.</p>
        {it.s.reviews.filter(r => r.check === it.k).map((r, i) => <p key={i} className="muted">{fmt(r.at)}: {r.decision} {r.note}</p>)}</> : <p className="muted">Select an item from the queue.</p>}{msg && <p role="status">{msg}</p>}</Card></div>}</>;
}
export function Rules() {
  const [rules, setRules] = useState<Rule[] | null>(null), [err, setErr] = useState("");
  if (rules === null && !err) api<Rule[]>("/api/rules").then(setRules).catch(e => setErr(e.message));
  return <><div className="head"><h1>Rule Management</h1></div><p className="note">All rules below are demonstration rules with no official source attached. They are read-only here; editing rules is not implemented.</p>
    {err ? <p role="alert" className="err">{err}</p> : !rules ? <p className="muted">Loading rules…</p> : <Card wide><div className="tw"><table><thead><tr><th>ID</th><th>Requirement</th><th>Field</th><th>Version</th><th>Status</th><th>Official source</th></tr></thead><tbody>{rules.map(r => <tr key={r.id}><td>{r.id}</td><td>{r.title}</td><td>{r.field}</td><td>{r.version}</td><td><span className="chip demo">{r.status}</span></td><td>{r.official_source ?? "None added"}</td></tr>)}</tbody></table></div></Card>}</>;
}
