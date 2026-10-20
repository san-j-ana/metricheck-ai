# MetriCheck AI (MVP core)
Decision-support tool, not an official legal authority. All rules are DEMO rules (no official source attached).

## Run
Backend: `cd backend && python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt && uvicorn app.main:app --reload` -> http://localhost:8000/docs
Frontend: `cd frontend && npm install && npm run dev` -> http://localhost:5173
Tests: `cd backend && pytest`

## Real OCR
Install the Tesseract binary (`apt install tesseract-ocr`), uncomment pytesseract/opencv/numpy in requirements.txt, reinstall. Without them `/api/scan` returns 503 and Demo Mode still works.

## Implemented vs demo vs future
- Implemented: FastAPI API, upload validation, OpenCV+Tesseract pipeline (needs deps), regex field extraction, rule engine, listing comparison, CSV report, audit log, tests.
- Demo: 3 sample products with simulated OCR (labelled in every result).
- Future: PostgreSQL/SQLAlchemy/Alembic, Docker Compose, auth and roles, PDF reports and PDF upload, Tailwind, extraction review/editing UI, review queue, rule management UI, food-claims module, dashboard charts, spaCy.

## Frontend pages (all wired to the API)
Dashboard, Scan Product, Compliance Results, Listing Comparison, Scan History, Reports (CSV only), Human Review, Rule Management.
Limits: data is in server memory (lost on restart); reviews are stored in memory with an audit entry but there is no login; extracted fields are read-only; rules are read-only; no PDF export; dashboard shows only scans from the current session.
