# MetriCheck AI

AI-assisted Legal Metrology label screening prototype. **A decision-support tool, not an official legal authority.** All built-in rules are DEMO rules, with no official source attached.

- `frontend/`: React 18 + TypeScript + Vite (deployed on Vercel)
- `backend/`: FastAPI + Tesseract/OpenCV OCR + regex extraction + rule engine (deployed on Render via Docker)
- `e2e/`: Playwright browser test that drives the real UI against the real backend

Deployment: see **[DEPLOY.md](DEPLOY.md)**.

## Run locally
Backend (Python 3.12; install Tesseract for real OCR: `sudo apt install tesseract-ocr`, or the Windows installer):
```bash
cd backend
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload                         # http://localhost:8000/docs
```
Frontend:
```bash
cd frontend
npm ci
npm run dev                                           # http://localhost:5173 (proxies /api to :8000)
```

## Tests
```bash
cd backend && pytest                                   # 33 tests (2 need Tesseract; they are skipped without it)
DATABASE_URL=postgresql://... pytest                   # same suite against PostgreSQL (uses and wipes that DB!)
cd frontend && npm test                                # Vitest regression tests (navigation, API URL)
cd frontend && npm run build                           # production build (tsc + vite)
```
Browser end-to-end (needs Playwright + Chromium):
```bash
# terminal 1: empty DB, allow the test origin
cd backend && DB_PATH=/tmp/e2e.db CORS_ORIGINS=http://localhost:4173 uvicorn app.main:app --port 8000
# terminal 2
cd frontend && VITE_API_BASE_URL=http://localhost:8000 npm run build && python -m http.server 4173 --directory dist
# terminal 3
node e2e/e2e.cjs http://localhost:4173/                # screenshots + results in e2e/output/
```

## Configuration
| Where | Variable | Purpose |
|---|---|---|
| Vercel | `VITE_API_BASE_URL` | Backend URL, baked in at build time. A Vercel build fails if it is missing. |
| Render | `CORS_ORIGINS` | Comma-separated exact frontend origins |
| Render | `CORS_ORIGIN_REGEX` | Optional regex for Vercel preview URLs |
| Render | `DATABASE_URL` | PostgreSQL. If unset, SQLite at `DB_PATH` (default `backend/data/metricheck.db`) |
| Render | `MAX_UPLOAD_MB` | Upload limit (default 8) |
| Render | `ADMIN_TOKEN` | Optional; protects rule add/edit/delete (`X-Admin-Token` header) |

## API
| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | status, storage backend, OCR availability |
| POST | `/api/scan` | multipart: `file` (JPG/PNG), `product_name`, optional `category`, `imported`, `listing_mrp`, `listing_qty`, `listing_unit`, `listing_url` |
| POST | `/api/demo/scan/{demo-pass,demo-missing,demo-mismatch}` | simulated label text, clearly labelled as demo |
| GET | `/api/scans`, `/api/scans/{id}` | stored scans |
| POST | `/api/scans/{id}/listing` | `{mrp?, quantity?, unit, url?}`: compare listing vs label |
| GET | `/api/scans/{id}/report.csv` | CSV download (checks + review notes) |
| GET/POST | `/api/scans/{id}/reviews` | `{check, decision: accept\|dismiss\|modify\|needs_evidence, note}` |
| GET/POST | `/api/rules` | list / create (`field` must be one of `/api/rules/fields`) |
| PATCH/DELETE | `/api/rules/{id}` | edit (bumps version) / enable-disable / delete custom rules |
| GET | `/api/audit` | audit log |

Errors are always `{"detail": "<message>"}`.

## What is real vs demo vs not implemented
- **Real:** OCR pipeline (Tesseract + OpenCV), field extraction, rule engine, listing comparison, CSV report, human review with audit log, rule management (CRUD, versioned), persistent storage (PostgreSQL or SQLite).
- **Demo:** 3 sample products with simulated OCR text (labelled "Simulated demo data" everywhere). The 5 built-in rules are illustrative.
- **Not implemented:** login/roles, PDF export, PDF upload, editing extracted fields, marketplace scraping (listing values are typed in).
