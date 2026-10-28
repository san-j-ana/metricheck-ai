"""Persistent storage for scans, rules and the audit log.

Two backends, chosen by environment variable:
  * DATABASE_URL=postgresql://...  -> PostgreSQL (durable; recommended for Render)
  * otherwise                      -> SQLite file at DB_PATH (default: backend/data/metricheck.db)

Each record is stored as a JSON document in a small table, so the API shape stays
exactly what the frontend expects. A fresh connection is opened per operation,
which is simple and safe for this prototype's traffic.
"""
import json
import os
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from pathlib import Path

DATABASE_URL = os.getenv("DATABASE_URL", "").strip()
# Render and Heroku-style URLs sometimes use the postgres:// scheme
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]
IS_PG = DATABASE_URL.startswith("postgresql://")
DB_PATH = os.getenv("DB_PATH", str(Path(__file__).resolve().parent.parent / "data" / "metricheck.db"))
MAX_SCANS = int(os.getenv("MAX_SCANS", "500"))  # oldest scans are pruned beyond this (public demo safeguard)
_lock = threading.Lock()

SCHEMA = [
    "CREATE TABLE IF NOT EXISTS scans (id TEXT PRIMARY KEY, created TEXT NOT NULL, data TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS rules (id TEXT PRIMARY KEY, position INTEGER NOT NULL, data TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, at TEXT NOT NULL, data TEXT NOT NULL)",
]


def backend_name():
    return "postgresql" if IS_PG else "sqlite"


@contextmanager
def _conn():
    if IS_PG:
        import psycopg  # imported lazily so SQLite-only installs do not need it
        with psycopg.connect(DATABASE_URL, connect_timeout=10) as c:
            yield c
    else:
        Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
        with _lock:
            c = sqlite3.connect(DB_PATH)
            try:
                yield c
                c.commit()
            finally:
                c.close()


def _q(sql):
    """Write SQL with '?' placeholders; translate for psycopg."""
    return sql.replace("?", "%s") if IS_PG else sql


def _exec(sql, params=()):
    with _conn() as c:
        cur = c.cursor()
        cur.execute(_q(sql), params)
        rows = cur.fetchall() if cur.description else None
        return rows


def init(default_rules):
    with _conn() as c:
        cur = c.cursor()
        for s in SCHEMA:
            cur.execute(s)
        cur.execute("SELECT COUNT(*) FROM rules")
        if cur.fetchone()[0] == 0:
            for i, r in enumerate(default_rules):
                cur.execute(_q("INSERT INTO rules (id, position, data) VALUES (?, ?, ?)"), (r["id"], i, json.dumps(r)))


# ---- scans ---------------------------------------------------------------
def save_scan(scan):
    _exec("INSERT INTO scans (id, created, data) VALUES (?, ?, ?) "
          "ON CONFLICT (id) DO UPDATE SET data = excluded.data", (scan["id"], scan["created"], json.dumps(scan)))
    n = _exec("SELECT COUNT(*) FROM scans")[0][0]
    if n > MAX_SCANS:
        _exec("DELETE FROM scans WHERE id IN (SELECT id FROM scans ORDER BY created ASC LIMIT ?)", (n - MAX_SCANS,))


def list_scans():
    return [json.loads(r[0]) for r in _exec("SELECT data FROM scans ORDER BY created ASC")]


def get_scan(sid):
    rows = _exec("SELECT data FROM scans WHERE id = ?", (sid,))
    return json.loads(rows[0][0]) if rows else None


# ---- rules ---------------------------------------------------------------
def list_rules():
    return [json.loads(r[0]) for r in _exec("SELECT data FROM rules ORDER BY position ASC, id ASC")]


def get_rule(rid):
    rows = _exec("SELECT data FROM rules WHERE id = ?", (rid,))
    return json.loads(rows[0][0]) if rows else None


def insert_rule(rule):
    pos = _exec("SELECT COALESCE(MAX(position), -1) + 1 FROM rules")[0][0]
    _exec("INSERT INTO rules (id, position, data) VALUES (?, ?, ?)", (rule["id"], pos, json.dumps(rule)))


def update_rule(rule):
    _exec("UPDATE rules SET data = ? WHERE id = ?", (json.dumps(rule), rule["id"]))


def delete_rule(rid):
    _exec("DELETE FROM rules WHERE id = ?", (rid,))


# ---- audit ---------------------------------------------------------------
def add_audit(entry):
    _exec("INSERT INTO audit (id, at, data) VALUES (?, ?, ?)", (uuid.uuid4().hex, entry["at"], json.dumps(entry)))


def list_audit(limit=500):
    rows = _exec("SELECT data FROM audit ORDER BY at DESC LIMIT ?", (limit,))
    return [json.loads(r[0]) for r in reversed(rows)]


def reset_all(default_rules):
    """Used by tests only."""
    for t in ("scans", "rules", "audit"):
        _exec(f"DELETE FROM {t}")
    init(default_rules)
