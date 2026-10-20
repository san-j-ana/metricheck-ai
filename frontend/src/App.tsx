import { useCallback, useEffect, useState } from "react";
import { LayoutDashboard, ScanLine, ListChecks, GitCompare, History as Hist, FileText, UserCheck, Scale, Search, Bell, Menu, User } from "lucide-react";
import { api, Scan, REVIEW, FLAGGED } from "./api";
import * as Pg from "./pages";
const NAV = [["dashboard", "Dashboard", LayoutDashboard], ["scan", "Scan Product", ScanLine], ["results", "Compliance Results", ListChecks], ["compare", "Listing Comparison", GitCompare], ["history", "Scan History", Hist], ["reports", "Reports", FileText], ["review", "Human Review", UserCheck], ["rules", "Rule Management", Scale]] as const;
export default function App() {
  const [page, setPage] = useState("dashboard"), [scans, setScans] = useState<Scan[]>([]), [sel, setSel] = useState<Scan | null>(null), [err, setErr] = useState(""), [open, setOpen] = useState(false), [q, setQ] = useState(""), [menu, setMenu] = useState(false);
  const reload = useCallback(async () => { try { const s = await api<Scan[]>("/api/scans"); setScans(s); setSel(c => c ? s.find(x => x.id === c.id) ?? c : c); setErr(""); } catch (e) { setErr((e as Error).message); } }, []);
  useEffect(() => { reload(); }, [reload]);
  const go = (p: string, id?: string) => { if (id) setSel(scans.find(s => s.id === id) ?? sel); setPage(p); setOpen(false); window.scrollTo(0, 0); };
  const open_ = scans.flatMap(s => s.checks).filter(c => c.result === REVIEW || c.result === FLAGGED).length;
  const props = { scans, sel, go, reload, setSel, query: q };
  const view = { dashboard: Pg.Dashboard, scan: Pg.ScanPage, results: Pg.Results, compare: Pg.Compare, history: Pg.History, reports: Pg.Reports, review: Pg.ReviewPage, rules: Pg.Rules }[page] as (p: typeof props) => JSX.Element;
  return <div className="app"><aside className={open ? "open" : ""}><div className="logo">MetriCheck<span> AI</span></div><nav aria-label="Main">{NAV.map(([id, label, Icon]) => <a key={id} href={`#${id}`} className={page === id ? "on" : ""} aria-current={page === id ? "page" : undefined} onClick={e => { e.preventDefault(); go(id); }}><Icon size={18} />{label}</a>)}</nav><p className="side-note">Decision-support tool. Not an official legal authority.</p></aside>
    <div className="col"><header className="top"><button className="icon menu" aria-label="Menu" onClick={() => setOpen(!open)}><Menu /></button>
      <label className="search"><Search size={16} /><input aria-label="Search scans" placeholder="Search scans by product" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === "Enter" && go("history")} /></label>
      <button className="icon" aria-label={`Notifications: ${open_} open items`} onClick={() => go("review")}><Bell />{open_ > 0 && <em>{open_}</em>}</button>
      <div className="prof"><button className="icon" aria-label="Profile" onClick={() => setMenu(!menu)}><User /></button>{menu && <div className="pop">Prototype user<br /><small>No login or roles yet.</small></div>}</div></header>
      <main>{err && <p role="alert" className="err banner">{err}</p>}{view(props)}</main></div></div>;
}
