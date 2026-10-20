import { ReactNode } from "react";
import { Scan, API_BASE } from "./api";
export const Status = ({ s }: { s: string }) => <span className={`chip ${s === "Passed" ? "ok" : s === "Flagged" ? "bad" : "rev"}`}>{s}</span>;
export const Mode = ({ source }: { source: string }) => <span className={`chip ${source.startsWith("demo") ? "demo" : "real"}`}>{source.startsWith("demo") ? "Simulated demo data" : "Real OCR"}</span>;
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h3>{title}</h3>{children}</div>;
export const Card = ({ title, children, wide }: { title?: string; children: ReactNode; wide?: boolean }) => <section className={`card${wide ? " wide" : ""}`}>{title && <h3>{title}</h3>}{children}</section>;
export const fmt = (d: string) => new Date(d).toLocaleString();
export const Bars = ({ data }: { data: [string, number][] }) => { const m = Math.max(1, ...data.map(d => d[1])); return <div className="bars">{data.map(([k, v]) => <div key={k} className="bar"><span>{k}</span><i style={{ width: `${(v / m) * 100}%` }} /><b>{v}</b></div>)}</div>; };
export const csvLink = (s: Scan) => <a className="btn ghost" href={`${API_BASE}/api/scans/${s.id}/report.csv`} download>Download CSV</a>;
