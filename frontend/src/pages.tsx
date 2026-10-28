import { useEffect, useState, DragEvent, ReactNode } from "react";
import { api, json, download, Scan, Rule, Health, PASSED, FLAGGED, REVIEW, LISTING_CATS, checkKey } from "./api";
import { Status, Mode, Empty, Card, fmt, Bars, Loading } from "./ui";

type Nav = (p: string, id?: string) => void;
export type P = { scans: Scan[]; loading: boolean; loadErr: string; sel: Scan | null; selId: string | null; go: Nav; reload: () => Promise<void>; query: string; health: Health | null };
const CATS: Record<string, string> = { missing_or_unreadable: "Missing or unreadable", invalid_or_inconsistent: "Invalid or inconsistent", listing_discrepancy: "Listing vs label", listing_not_comparable: "Listing not comparable", cannot_complete: "Cannot complete automatically" };
const errMsg = (e: unknown) => (e as Error).message;

/** Shared guard for pages that need the scan list: distinguishes loading / load error / real empty state. */
function ScansGate({ loading, loadErr, scans, reload, children, empty }: P & { children: ReactNode; empty: ReactNode }) {
  if (loading) return <Loading text="Loading scans from the server… (a sleeping free server can take up to a minute)" />;
  if (loadErr && !scans.length) return <Empty title="Could not load scans"><p className="err">{loadErr}</p><button className="btn" onClick={reload}>Retry</button></Empty>;
  return <>{scans.length ? children : empty}</>;
}

function ScanPicker({ scans, value, onChange, label = "Scan" }: { scans: Scan[]; value: string; onChange: (id: string) => void; label?: string }) {
  return <label className="picker">{label}<select value={value} onChange={e => onChange(e.target.value)}>
    {[...scans].reverse().map(s => <option key={s.id} value={s.id}>{s.product} · {fmt(s.created)}{s.source.startsWith("demo") ? " (demo)" : ""}</option>)}</select></label>;
}

export function Dashboard(props: P) {
  const { scans, go, reload } = props;
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const checks = scans.flatMap(s => s.checks);
  const days: Record<string, number> = {}; scans.forEach(s => { const d = s.created.slice(0, 10); days[d] = (days[d] || 0) + 1; });
  const cats: Record<string, number> = {}; checks.filter(c => c.category !== "ok").forEach(c => { cats[CATS[c.category] || c.category] = (cats[CATS[c.category] || c.category] || 0) + 1; });
  const loadDemo = async () => {
    setBusy(true); setErr("");
    try { for (const id of ["demo-pass", "demo-missing", "demo-mismatch"]) await api("/api/demo/scan/" + id, { method: "POST" }); await reload(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const stats: [string, number | string][] = props.loading || (props.loadErr && !scans.length) ? [["Products scanned", "–"], ["Passed checks", "–"], ["Products flagged", "–"], ["Awaiting human review", "–"]]
    : [["Products scanned", scans.length], ["Passed checks", checks.filter(c => c.result === PASSED).length], ["Products flagged", scans.filter(s => s.summary.overall === FLAGGED).length], ["Awaiting human review", scans.filter(s => s.summary.overall === REVIEW).length]];
  const storage = props.health ? (props.health.storage === "postgresql" ? "Figures come from scans stored in the server database." : "Figures come from scans stored on the server (SQLite; may reset when the server restarts).") : "Figures come from scans stored on the server.";
  return <>
    <div className="head"><div><h1>Dashboard</h1><p className="muted">{storage} Nothing is pre-seeded.</p></div><button className="btn" onClick={() => go("scan")}>Scan New Product</button></div>
    <div className="stats">{stats.map(([k, v]) => <div className="stat" key={k}><b>{v}</b><span>{k}</span></div>)}</div>
    <ScansGate {...props} empty={<Empty title="No scans yet"><p>Run a sample scan to populate the dashboard with demonstration data.</p><button className="btn" disabled={busy} onClick={loadDemo}>{busy ? "Running demo scans…" : "Load 3 demo scans"}</button>{err && <p role="alert" className="err">{err}</p>}</Empty>}>
      <div className="grid2"><Card title="Scan activity by day"><Bars data={Object.entries(days)} /></Card><Card title="Issues by category">{Object.keys(cats).length ? <Bars data={Object.entries(cats)} /> : <p className="muted">No issues recorded.</p>}</Card></div>
      <Card title="Recent scans" wide><ScanTable scans={[...scans].reverse().slice(0, 5)} go={go} /></Card>
    </ScansGate></>;
}

export function ScanTable({ scans, go }: { scans: Scan[]; go: Nav }) {
  return <div className="tw"><table><thead><tr><th>Product</th><th>Date</th><th>Status</th><th>Passed</th><th>Flagged</th><th>Review</th><th>Data</th><th></th></tr></thead><tbody>
    {scans.map(s => <tr key={s.id}><td>{s.product}</td><td>{fmt(s.created)}</td><td><Status s={s.summary.overall} /></td><td>{s.summary.counts[PASSED]}</td><td>{s.summary.counts[FLAGGED]}</td><td>{s.summary.counts[REVIEW]}</td><td><Mode source={s.source} /></td><td><button className="btn sm" onClick={() => go("results", s.id)}>Open</button></td></tr>)}</tbody></table></div>;
}

const TYPES = ["image/jpeg", "image/png"];
export function ScanPage({ go, reload, health }: P) {
  const maxMb = health?.max_upload_mb ?? 8;
  const [file, setFile] = useState<File | null>(null), [url, setUrl] = useState<string | null>(null), [busy, setBusy] = useState(""), [err, setErr] = useState(""), [drag, setDrag] = useState(false);
  const [f, setF] = useState({ product_name: "", category: "food", listing_url: "", listing_mrp: "", listing_qty: "", listing_unit: "g" });
  const [imported, setImported] = useState(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const pick = (x?: File) => {
    if (!x) return;
    if (!TYPES.includes(x.type)) { setErr(`“${x.name}” is not a JPG or PNG image.`); return; }
    if (x.size > maxMb * 1024 * 1024) { setErr(`“${x.name}” is ${(x.size / 1048576).toFixed(1)} MB; the limit is ${maxMb} MB.`); return; }
    setFile(x); setUrl(URL.createObjectURL(x)); setErr("");
  };
  const done = async (s: Scan) => { await reload(); go("results", s.id); };
  const submit = async () => {
    if (!file) return setErr("Choose a JPG or PNG label image first.");
    if (!f.product_name.trim()) return setErr("Enter a product name.");
    if (f.listing_mrp !== "" && !(Number(f.listing_mrp) > 0)) return setErr("Listing MRP must be a positive number.");
    if (f.listing_qty !== "" && !(Number(f.listing_qty) > 0)) return setErr("Listing net quantity must be a positive number.");
    setBusy("Uploading and running OCR…"); setErr("");
    const fd = new FormData(); fd.append("file", file); Object.entries(f).forEach(([k, v]) => v !== "" && fd.append(k, v.trim()));
    if (f.listing_qty === "") fd.delete("listing_unit");
    fd.append("imported", String(imported));
    try { await done(await api<Scan>("/api/scan", { method: "POST", body: fd })); }
    catch (e) { setErr(errMsg(e) + " You can still use a sample product on the right."); } finally { setBusy(""); }
  };
  const sample = async (id: string) => { setBusy("Running simulated demo scan…"); setErr(""); try { await done(await api<Scan>("/api/demo/scan/" + id, { method: "POST" })); } catch (e) { setErr(errMsg(e)); } finally { setBusy(""); } };
  const drop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); };
  const inp = (k: keyof typeof f, label: string, type = "text", extra = {}) => <label>{label}<input type={type} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} {...extra} /></label>;
  const ocrNote = !health ? "Checking whether real OCR is installed on the server…" : health.ocr_available ? `Real OCR is available on this server (${health.ocr_detail}).` : "Real OCR is NOT installed on this server, so uploads will be refused (503). Demo samples still work.";
  return <><div className="head"><h1>Scan Product</h1></div><div className="grid2">
    <Card title="Upload a label image"><div className="muted">Uploads use <Mode source="real" />. {ocrNote}</div>
      <label className={`drop${drag ? " on" : ""}`} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={drop}>
        {url ? <img src={url} alt="Label preview" /> : <span>Drag a JPG or PNG here (max {maxMb} MB), or click to browse</span>}
        <input type="file" accept="image/jpeg,image/png" onChange={e => pick(e.target.files?.[0])} /></label>
      {file && <p className="muted">Selected: {file.name} ({(file.size / 1024).toFixed(0)} KB)</p>}
      <div className="form">{inp("product_name", "Product name", "text", { maxLength: 120 })}<label>Category<select value={f.category} onChange={e => setF({ ...f, category: e.target.value })}><option value="food">Packaged food</option><option value="other">Other packaged commodity</option></select></label>
        {inp("listing_url", "Listing URL (optional, not fetched)", "url")}{inp("listing_mrp", "Listing MRP (₹)", "number", { min: 0, step: "0.01" })}{inp("listing_qty", "Listing net quantity", "number", { min: 0, step: "any" })}
        <label>Unit<select value={f.listing_unit} onChange={e => setF({ ...f, listing_unit: e.target.value })}>{["g", "kg", "ml", "l"].map(u => <option key={u}>{u}</option>)}</select></label></div>
      <label className="check"><input type="checkbox" checked={imported} onChange={e => setImported(e.target.checked)} /> Imported product (also checks country of origin)</label>
      {err && <p role="alert" className="err">{err}</p>}
      <button className="btn" disabled={!!busy} onClick={submit}>{busy || "Scan Product"}</button></Card>
    <Card title="Or use a sample product"><div className="muted">Label text is <Mode source="demo" />, not produced by OCR. Samples are illustrative, not real products.</div>
      {[["demo-pass", "Demo Oat Biscuits", "All demo checks pass"], ["demo-missing", "Demo Masala Mix", "Consumer-care declaration not detected"], ["demo-mismatch", "Demo Instant Noodles", "Listing differs from label"]].map(([id, n, d]) =>
        <button key={id} className="sample" disabled={!!busy} onClick={() => sample(id)}><b>{n}</b><span>{d}</span></button>)}
      {busy && <p className="muted" role="status">{busy}</p>}</Card></div></>;
}

export function Results(props: P) {
  const { sel, selId, go } = props;
  const [flt, setFlt] = useState("All"), [dl, setDl] = useState("");
  const head = <div className="head"><h1>Compliance Results</h1></div>;
  if (props.loading) return <>{head}<Loading text="Loading scan…" /></>;
  if (!sel) return <>{head}<Empty title={selId ? "Scan not found" : "No scan selected"}>{selId && <p className="muted">Scan {selId} is not on the server any more (it may have been pruned, or the server database was reset).</p>}<div className="row center"><button className="btn" onClick={() => go("scan")}>Scan a product</button>{props.scans.length > 0 && <button className="btn ghost" onClick={() => go("history")}>Open scan history</button>}</div></Empty></>;
  const rows = sel.checks.filter(c => flt === "All" || c.result === flt);
  const review = (c: typeof rows[number]) => [...sel.reviews].reverse().find(r => r.check === checkKey(c));
  const csv = async () => { setDl(""); try { await download(`/api/scans/${sel.id}/report.csv`, `metricheck-${sel.id}.csv`); } catch (e) { setDl(errMsg(e)); } };
  return <><div className="head"><div><h1>{sel.product}</h1><p className="muted">Scanned {fmt(sel.created)} <Mode source={sel.source} /> OCR confidence: {sel.ocr_confidence?.toFixed(0) ?? "n/a"}{sel.imported ? " · Imported product" : ""}</p></div><div className="row"><Status s={sel.summary.overall} /><button className="btn ghost" onClick={csv}>Download CSV</button><button className="btn ghost" onClick={() => go("reports", sel.id)}>Report preview</button></div></div>
    {dl && <p role="alert" className="err">{dl}</p>}
    <p className="note"><b>Flagged</b> = the rule failed on the extracted text (still verify on the physical label). <b>Needs Human Review</b> = the system could not decide (low OCR confidence or a listing discrepancy). Rules marked “demo” or “custom” are illustrative and are not verified legal requirements.</p>
    <Card title="Extracted fields (read-only in this prototype)">{Object.keys(sel.fields).length ? <div className="tw"><table><thead><tr><th>Field</th><th>Value</th><th>Source text</th></tr></thead><tbody>{Object.entries(sel.fields).map(([k, v]) => <tr key={k}><td>{k.replace(/_/g, " ")}</td><td>{v.value}</td><td className="muted">{v.source_text}</td></tr>)}</tbody></table></div> : <p className="muted">No declarations could be extracted from the text.</p>}
      {sel.extracted_text && <details><summary>{sel.source.startsWith("demo") ? "Simulated label text (demo)" : "Raw OCR text"}</summary><pre className="ocr">{sel.extracted_text}</pre></details>}</Card>
    <Card title="Checks" wide><div className="row" role="group" aria-label="Filter by status">{["All", PASSED, FLAGGED, REVIEW].map(x => <button key={x} className={`btn sm ${flt === x ? "" : "ghost"}`} onClick={() => setFlt(x)}>{x}</button>)}</div>
      {rows.length ? <div className="tw"><table><thead><tr><th>Requirement</th><th>Value</th><th>Result</th><th>Reason and evidence</th><th>Rule</th></tr></thead><tbody>{rows.map((c, i) => { const r = review(c); return <tr key={i}><td>{c.requirement}</td><td>{c.value ?? "–"}{c.listing_value !== undefined && <div className="muted">Listing: {c.listing_value}</div>}</td><td><Status s={c.result} />{r && <div className="muted">Reviewed: {r.decision.replace("_", " ")}</div>}</td><td>{c.reason}{c.evidence && <div className="muted">Evidence: {c.evidence}</div>}</td><td>{c.rule_id ? `${c.rule_id} v${c.rule_version} (${c.rule_status} rule${c.official_source ? `; reference: ${c.official_source}` : ", no official source"})` : "Listing comparison"}</td></tr>; })}</tbody></table></div> : <p className="muted">No checks match this filter.</p>}
      {sel.checks.some(c => c.result !== PASSED) && <button className="btn" onClick={() => go("review", sel.id)}>Review open items</button>}</Card></>;
}

export function Compare(props: P) {
  const { sel, scans, go, reload } = props;
  const [id, setId] = useState(sel?.id ?? scans[scans.length - 1]?.id ?? "");
  const s = scans.find(x => x.id === id) ?? null;
  const [f, setF] = useState({ mrp: "", quantity: "", unit: "g", url: "" });
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  useEffect(() => { if (!id && scans.length) setId(scans[scans.length - 1].id); }, [scans, id]);
  useEffect(() => { // prefill with the listing values already stored on the scan
    const l = s?.listing;
    setF({ mrp: l?.mrp != null ? String(l.mrp) : "", quantity: l?.net_quantity ? String(l.net_quantity.value) : "", unit: l?.net_quantity?.unit ?? "g", url: s?.listing_url ?? "" });
    setErr(""); setMsg("");
  }, [s?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async () => {
    if (!s) return;
    if (f.mrp === "" && f.quantity === "") return setErr("Enter the listing MRP and/or net quantity to compare.");
    if (f.mrp !== "" && !(Number(f.mrp) > 0)) return setErr("Listing MRP must be a positive number.");
    if (f.quantity !== "" && !(Number(f.quantity) > 0)) return setErr("Listing net quantity must be a positive number.");
    setBusy(true); setErr(""); setMsg("");
    try {
      const body: Record<string, unknown> = { unit: f.unit, url: f.url.trim() };
      if (f.mrp !== "") body.mrp = Number(f.mrp); if (f.quantity !== "") body.quantity = Number(f.quantity);
      const r = await api<Scan>(`/api/scans/${s.id}/listing`, json("POST", body));
      await reload(); setMsg(`Compared and saved. ${r.checks.filter(c => LISTING_CATS.includes(c.category)).length} item(s) need review.`);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const demo = async () => { setBusy(true); setErr(""); try { const r = await api<Scan>("/api/demo/scan/demo-mismatch", { method: "POST" }); await reload(); setId(r.id); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const diffs = s?.checks.filter(c => LISTING_CATS.includes(c.category)) ?? [];
  const field = (k: keyof typeof f, label: string, type = "number") => <label>{label}<input type={type} min={0} step="any" value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>;
  return <><div className="head"><h1>Listing Comparison</h1></div>
    <p className="note">A discrepancy is a review trigger, not a confirmed violation. Differences can come from product variants, old images, packaging updates or OCR errors. Marketplaces are never scraped; listing values are typed in or come from a sample.</p>
    <ScansGate {...props} empty={<Empty title="No scans to compare"><p>Scan a product first, or run the hypothetical mismatch sample (illustrative, not a real product).</p><div className="row center"><button className="btn" disabled={busy} onClick={demo}>Run demo mismatch</button><button className="btn ghost" onClick={() => go("scan")}>Scan a product</button></div>{err && <p role="alert" className="err">{err}</p>}</Empty>}>
      <div className="grid2"><Card title="Listing values to compare">
        <ScanPicker scans={scans} value={id} onChange={setId} label="Label scan" />
        {s && <p className="muted">Label: MRP {s.fields.mrp?.value ?? "not extracted"} · Net quantity {s.fields.net_quantity?.value ?? "not extracted"} <Mode source={s.source} /></p>}
        <div className="form">{field("mrp", "Listing MRP (₹)")}{field("quantity", "Listing net quantity")}<label>Unit<select value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })}>{["g", "kg", "ml", "l"].map(u => <option key={u}>{u}</option>)}</select></label>{field("url", "Listing URL (optional, not fetched)", "url")}</div>
        {err && <p role="alert" className="err">{err}</p>}{msg && <p role="status" className="ok-msg">{msg}</p>}
        <button className="btn" disabled={busy || !s} onClick={run}>{busy ? "Comparing…" : "Compare with label"}</button></Card>
        <Card title={s ? `${s.product} (${s.source.startsWith("demo") ? "hypothetical demo data" : "real OCR"})` : "Result"}>{!s ? <p className="muted">Select a scan.</p> : !s.listing ? <p className="muted">No listing values have been entered for this scan yet.</p> : <>
          {diffs.length ? <div className="tw"><table><thead><tr><th>Item</th><th>Listing</th><th>Label</th><th>Result</th></tr></thead><tbody>
            {diffs.map((c, i) => <tr key={i}><td>{c.requirement.replace("Listing vs label: ", "")}</td><td>{c.listing_value}</td><td>{c.value ?? "not extracted"}</td><td><Status s={c.result} /><div className="muted">{c.category === "listing_not_comparable" ? "Could not compare" : "Potential discrepancy, review required"}</div></td></tr>)}</tbody></table></div>
            : <p>No discrepancies: the listing values entered match the label.</p>}
          {diffs.length > 0 && <button className="btn" onClick={() => go("review", s.id)}>Send to Human Review</button>}</>}</Card></div>
    </ScansGate></>;
}

export function History(props: P) {
  const { scans, go, query } = props;
  const [q, setQ] = useState(query), [st, setSt] = useState("All");
  const rows = [...scans].reverse().filter(s => (st === "All" || s.summary.overall === st) && s.product.toLowerCase().includes(q.trim().toLowerCase()));
  return <><div className="head"><h1>Scan History</h1></div>
    <ScansGate {...props} empty={<Empty title="No scans yet"><p>Run one from Scan Product.</p><button className="btn" onClick={() => go("scan")}>Scan a product</button></Empty>}>
      <div className="row"><input aria-label="Search scans" placeholder="Search product name" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="Status filter" value={st} onChange={e => setSt(e.target.value)}>{["All", PASSED, FLAGGED, REVIEW].map(x => <option key={x}>{x}</option>)}</select><span className="muted">{rows.length} of {scans.length}</span></div>
      {rows.length ? <Card wide><ScanTable scans={rows} go={go} /></Card> : <Empty title="No scans match"><p>Try a different search or status filter.</p></Empty>}
    </ScansGate></>;
}

export function Reports(props: P) {
  const { sel, scans, go } = props;
  const [id, setId] = useState(sel?.id ?? scans[scans.length - 1]?.id ?? "");
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  useEffect(() => { if (!scans.find(x => x.id === id) && scans.length) setId(scans[scans.length - 1].id); }, [scans, id]);
  const s = scans.find(x => x.id === id);
  const csv = async () => { if (!s) return; setBusy(true); setErr(""); setMsg(""); try { setMsg(`Downloaded ${await download(`/api/scans/${s.id}/report.csv`, `metricheck-${s.id}.csv`)}`); } catch (e) { setErr("Report download failed: " + errMsg(e)); } finally { setBusy(false); } };
  return <><div className="head"><h1>Reports</h1>{s && <button className="btn ghost" disabled={busy} onClick={csv}>{busy ? "Preparing CSV…" : "Download CSV"}</button>}</div>
    <ScansGate {...props} empty={<Empty title="No reports yet"><button className="btn" onClick={() => go("scan")}>Scan a product</button></Empty>}>
      <div className="row"><ScanPicker scans={scans} value={id} onChange={setId} label="Report for" /></div>
      {err && <p role="alert" className="err">{err}</p>}{msg && <p role="status" className="ok-msg">{msg}</p>}
      {s && <article className="paper"><header><h2>Compliance screening report</h2><p>{s.product} · {fmt(s.created)} · <Mode source={s.source} /></p></header>
        <p>Passed {s.summary.counts[PASSED]} · Flagged {s.summary.counts[FLAGGED]} · Unresolved {s.summary.counts[REVIEW]} · Overall: <Status s={s.summary.overall} /></p>
        <ul>{s.checks.map((c, i) => <li key={i}><b>{c.requirement}</b>: <Status s={c.result} /> {c.reason}</li>)}</ul>
        <h4>Reviewer notes</h4>{s.reviews.length ? <ul>{s.reviews.map((r, i) => <li key={i}>{r.check}: {r.decision.replace("_", " ")}: {r.note || "(no note)"} ({fmt(r.at)})</li>)}</ul> : <p className="muted">None recorded.</p>}
        <footer>{s.disclaimer} Rules are demo/custom rules, not verified legal requirements. PDF export is not implemented; use CSV (it contains the same checks and review notes).</footer></article>}
    </ScansGate></>;
}

export function ReviewPage(props: P) {
  const { scans, sel, reload } = props;
  const items = [...scans].reverse().flatMap(s => s.checks.filter(c => c.result !== PASSED).map(c => ({ s, c, k: checkKey(c), done: s.reviews.some(r => r.check === checkKey(c)) })));
  const first = items.find(i => sel && i.s.id === sel.id && !i.done) ?? items.find(i => sel && i.s.id === sel.id) ?? items.find(i => !i.done);
  const [cur, setCur] = useState<string>(first ? first.s.id + "|" + first.k : "");
  const [dec, setDec] = useState("accept"), [note, setNote] = useState(""), [msg, setMsg] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const it = items.find(i => i.s.id + "|" + i.k === cur);
  const save = async () => {
    if (!it) return;
    if (dec === "modify" && !note.trim()) return setErr("Add a note describing the correction when modifying a finding.");
    setBusy(true); setErr(""); setMsg("");
    try { await api(`/api/scans/${it.s.id}/reviews`, json("POST", { check: it.k, decision: dec, note })); await reload(); setNote(""); setMsg("Review saved on the server."); }
    catch (e) { setErr("Not saved: " + errMsg(e)); } finally { setBusy(false); }
  };
  const pending = items.filter(i => !i.done).length;
  return <><div className="head"><h1>Human Review</h1>{items.length > 0 && <p className="muted">{pending} unreviewed of {items.length} open items</p>}</div>
    <ScansGate {...props} empty={<Empty title="Nothing to review"><p>Flagged and uncertain checks appear here after a scan.</p></Empty>}>
      {!items.length ? <Empty title="Nothing to review"><p>All checks on all scans passed.</p></Empty> : <div className="grid2"><Card title="Queue"><div className="queue">{items.map(i => <button key={i.s.id + i.k} className={`sample${cur === i.s.id + "|" + i.k ? " on" : ""}`} onClick={() => { setCur(i.s.id + "|" + i.k); setMsg(""); setErr(""); }}><b>{i.s.product}</b>{i.done && <span className="chip ok tag">Reviewed</span>}<span>{i.c.requirement} · {i.c.result}</span></button>)}</div></Card>
        <Card title="Decision">{it ? <><p><b>{it.c.requirement}</b></p><p><Status s={it.c.result} /> {it.c.reason}</p>{it.c.evidence && <p className="muted">Evidence: {it.c.evidence}</p>}
          <label>Decision<select value={dec} onChange={e => setDec(e.target.value)}><option value="accept">Accept finding</option><option value="dismiss">Dismiss finding</option><option value="modify">Modify finding (note required)</option><option value="needs_evidence">Needs further evidence</option></select></label>
          <label>Reviewer note<textarea rows={4} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label><button className="btn" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save review"}</button>
          {err && <p role="alert" className="err">{err}</p>}{msg && <p role="status" className="ok-msg">{msg}</p>}
          <p className="note">Decisions are stored on the server with an audit entry. There is no login, so reviewer identity is not recorded. Nothing is filed with any authority.</p>
          <h4>History for this item</h4>{it.s.reviews.filter(r => r.check === it.k).length ? it.s.reviews.filter(r => r.check === it.k).map((r, i) => <p key={i} className="muted">{fmt(r.at)}: {r.decision.replace("_", " ")} {r.note && `— ${r.note}`}</p>) : <p className="muted">No decisions yet.</p>}</> : <p className="muted">Select an item from the queue.</p>}</Card></div>}
    </ScansGate></>;
}

const TOKEN_KEY = "metricheck-admin-token";
const readToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; } };
type Draft = { id?: string; field: string; title: string; applies_if_imported: boolean; enabled: boolean; official_source: string };
const blank: Draft = { field: "mrp", title: "", applies_if_imported: false, enabled: true, official_source: "" };

export function Rules({ health }: P) {
  const [rules, setRules] = useState<Rule[] | null>(null), [fields, setFields] = useState<Record<string, string>>({});
  const [err, setErr] = useState(""), [msg, setMsg] = useState(""), [busy, setBusy] = useState("");
  const [edit, setEdit] = useState<string | null>(null), [draft, setDraft] = useState<Draft>(blank), [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [token, setToken] = useState(readToken);
  const load = async () => { try { const [r, f] = await Promise.all([api<Rule[]>("/api/rules"), api<Record<string, string>>("/api/rules/fields")]); setRules(r); setFields(f); setErr(""); } catch (e) { setErr(errMsg(e)); } };
  useEffect(() => { load(); }, []);
  const saveToken = (t: string) => { setToken(t); try { sessionStorage.setItem(TOKEN_KEY, t); } catch { /* storage unavailable */ } };
  const auth: Record<string, string> = token ? { "X-Admin-Token": token } : {};
  const act = async (label: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(label); setErr(""); setMsg("");
    try { await fn(); await load(); setMsg(ok); return true; } catch (e) { setErr(errMsg(e)); return false; } finally { setBusy(""); }
  };
  const submit = async () => {
    if (draft.title.trim().length < 5) return setErr("Requirement text must be at least 5 characters.");
    const body = { field: draft.field, title: draft.title.trim(), applies_if_imported: draft.applies_if_imported, enabled: draft.enabled, official_source: draft.official_source.trim() || null };
    const ok = edit === "new" ? await act("save", () => api("/api/rules", json("POST", body, auth)), "Rule added. It applies to new scans; existing scan results are unchanged.")
      : await act("save", () => api(`/api/rules/${edit}`, json("PATCH", body, auth)), "Rule updated (new version). It applies to new scans; existing results keep the version they used.");
    if (ok) setEdit(null);
  };
  const startEdit = (r?: Rule) => { setMsg(""); setErr(""); setConfirmDel(null); setEdit(r ? r.id : "new"); setDraft(r ? { field: r.field, title: r.title, applies_if_imported: r.applies_if_imported, enabled: r.enabled, official_source: r.official_source ?? "" } : blank); };
  const form = <Card title={edit === "new" ? "Add rule" : `Edit ${edit}`}><div className="form">
    <label>Field checked<select value={draft.field} onChange={e => setDraft({ ...draft, field: e.target.value })}>{Object.entries(fields).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    <label>Requirement<input value={draft.title} maxLength={160} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Date declaration present" /></label>
    <label>Reference (optional, shown as unverified)<input value={draft.official_source} maxLength={300} onChange={e => setDraft({ ...draft, official_source: e.target.value })} placeholder="e.g. rule/section you are citing" /></label></div>
    <label className="check"><input type="checkbox" checked={draft.applies_if_imported} onChange={e => setDraft({ ...draft, applies_if_imported: e.target.checked })} /> Only for imported products</label>
    <label className="check"><input type="checkbox" checked={draft.enabled} onChange={e => setDraft({ ...draft, enabled: e.target.checked })} /> Enabled</label>
    <p className="muted">A rule passes when its field is found on the label with a plausible value. Only fields the extractor can read are offered.</p>
    <div className="row"><button className="btn" disabled={!!busy} onClick={submit}>{busy === "save" ? "Saving…" : "Save rule"}</button><button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button></div></Card>;
  return <><div className="head"><h1>Rule Management</h1>{rules && !edit && <button className="btn" onClick={() => startEdit()}>Add rule</button>}</div>
    <p className="note">Built-in rules are demonstration rules with no official source attached; they can be edited or disabled but not deleted. Changes apply to new scans only, and every change gets a new version and an audit entry.</p>
    {health?.rules_write_protected && <label className="row">Admin token (required to change rules on this server)<input type="password" value={token} onChange={e => saveToken(e.target.value)} /></label>}
    {err && <p role="alert" className="err">{err}</p>}{msg && <p role="status" className="ok-msg">{msg}</p>}
    {edit && form}
    {!rules ? (err ? <button className="btn" onClick={load}>Retry</button> : <Loading text="Loading rules…" />) : <Card wide><div className="tw"><table><thead><tr><th>ID</th><th>Requirement</th><th>Field</th><th>Version</th><th>Status</th><th>Reference</th><th>Enabled</th><th></th></tr></thead><tbody>{rules.map(r => <tr key={r.id} className={r.enabled ? "" : "off"}><td>{r.id}</td><td>{r.title}{r.applies_if_imported && <div className="muted">Imported products only</div>}</td><td>{r.field}</td><td>{r.version}</td><td><span className="chip demo">{r.status}</span></td><td>{r.official_source ? <>{r.official_source}<div className="muted">(unverified)</div></> : "None added"}</td>
      <td><label className="check"><input type="checkbox" aria-label={`Enable ${r.id}`} checked={r.enabled} disabled={!!busy} onChange={e => act("toggle", () => api(`/api/rules/${r.id}`, json("PATCH", { enabled: e.target.checked }, auth)), `${r.id} ${e.target.checked ? "enabled" : "disabled"}.`)} /> {r.enabled ? "On" : "Off"}</label></td>
      <td><div className="row nowrap"><button className="btn sm ghost" onClick={() => startEdit(r)}>Edit</button>{!r.builtin && (confirmDel === r.id ? <><button className="btn sm danger" disabled={!!busy} onClick={() => act("del", () => api(`/api/rules/${r.id}`, { method: "DELETE", headers: auth }), `${r.id} deleted.`).then(() => setConfirmDel(null))}>Confirm delete</button><button className="btn sm ghost" onClick={() => setConfirmDel(null)}>Keep</button></> : <button className="btn sm ghost" onClick={() => setConfirmDel(r.id)}>Delete</button>)}</div></td></tr>)}</tbody></table></div></Card>}</>;
}
