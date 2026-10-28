import { useCallback, useEffect, useState, ComponentType } from "react";
import { LayoutDashboard, ScanLine, ListChecks, GitCompare, History as Hist, FileText, UserCheck, Scale, Search, Bell, Menu, User } from "lucide-react";
import { api, Scan, Health, PASSED, checkKey } from "./api";
import * as Pg from "./pages";

const NAV = [["dashboard", "Dashboard", LayoutDashboard], ["scan", "Scan Product", ScanLine], ["results", "Compliance Results", ListChecks], ["compare", "Listing Comparison", GitCompare], ["history", "Scan History", Hist], ["reports", "Reports", FileText], ["review", "Human Review", UserCheck], ["rules", "Rule Management", Scale]] as const;
type PageId = typeof NAV[number][0];
const PAGES = NAV.map(n => n[0]) as readonly string[];

// Page components are RENDERED as <View /> (never called as functions), so each page owns its own hooks.
const VIEWS: Record<PageId, ComponentType<Pg.P>> = { dashboard: Pg.Dashboard, scan: Pg.ScanPage, results: Pg.Results, compare: Pg.Compare, history: Pg.History, reports: Pg.Reports, review: Pg.ReviewPage, rules: Pg.Rules };

/** URL hash holds "#page" or "#page/scanId", so refresh and the browser Back button keep your place. */
function readHash(): { page: PageId; id: string | null } {
  const [p, id] = window.location.hash.replace(/^#\/?/, "").split("/");
  return { page: (PAGES.includes(p) ? p : "dashboard") as PageId, id: id || null };
}

export default function App() {
  const [route, setRoute] = useState(readHash);
  const [scans, setScans] = useState<Scan[] | null>(null); // null = still loading
  const [err, setErr] = useState("");
  const [health, setHealth] = useState<Health | null>(null);
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [menu, setMenu] = useState(false);
  const [lastId, setLastId] = useState<string | null>(route.id);

  const reload = useCallback(async () => {
    try { setScans(await api<Scan[]>("/api/scans")); setErr(""); }
    catch (e) { setErr((e as Error).message); setScans(s => s ?? []); }
  }, []);
  useEffect(() => { reload(); api<Health>("/api/health").then(setHealth).catch(() => setHealth(null)); }, [reload]);
  useEffect(() => {
    const on = () => { const r = readHash(); setRoute(r); if (r.id) setLastId(r.id); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const go = useCallback((p: string, id?: string) => {
    const sid = id ?? lastId;
    if (id) setLastId(id);
    const h = `#${p}${sid && p !== "dashboard" ? "/" + sid : ""}`;
    if (window.location.hash !== h) window.location.hash = h;
    setRoute(readHash()); // switch immediately; the async hashchange event then finds nothing new
    setOpen(false); window.scrollTo(0, 0);
  }, [lastId]);

  const selId = route.id ?? lastId;
  const sel = scans?.find(s => s.id === selId) ?? null;
  const openItems = (scans ?? []).reduce((n, s) => n + s.checks.filter(c => c.result !== PASSED && !s.reviews.some(r => r.check === checkKey(c))).length, 0);
  const View = VIEWS[route.page];
  const props: Pg.P = { scans: scans ?? [], loading: scans === null, loadErr: err, sel, selId, go, reload, query: q, health };

  return <div className="app"><aside className={open ? "open" : ""}><div className="logo">MetriCheck<span> AI</span></div><nav aria-label="Main">{NAV.map(([id, label, Icon]) => <a key={id} href={`#${id}`} className={route.page === id ? "on" : ""} aria-current={route.page === id ? "page" : undefined} onClick={e => { e.preventDefault(); go(id); }}><Icon size={18} />{label}</a>)}</nav><p className="side-note">Decision-support tool. Not an official legal authority.</p></aside>
    <div className="col"><header className="top"><button className="icon menu" aria-label="Menu" onClick={() => setOpen(!open)}><Menu /></button>
      <label className="search"><Search size={16} /><input aria-label="Search scans" placeholder="Search scans by product" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && go("history")} /></label>
      <button className="icon" aria-label={`Notifications: ${openItems} unreviewed items`} onClick={() => go("review")}><Bell />{openItems > 0 && <em>{openItems}</em>}</button>
      <div className="prof"><button className="icon" aria-label="Profile" onClick={() => setMenu(!menu)}><User /></button>{menu && <div className="pop">Prototype user<br /><small>No login or roles yet.</small></div>}</div></header>
      <main>{err && <p role="alert" className="err banner">{err} <button className="btn sm ghost" onClick={reload}>Retry</button></p>}<View key={route.page} {...props} /></main></div></div>;
}
