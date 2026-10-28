# Deploying MetriCheck AI

Frontend: Vercel (`frontend/`). Backend: Render (`backend/`, Docker image with Tesseract). Database: PostgreSQL via `DATABASE_URL`.

Current URLs:
- Frontend (production): https://metricheck-ai.vercel.app
- Backend: https://metricheck-ai-y4c6.onrender.com (docs at `/docs`, health at `/api/health`)

## Why the live site broke (for reference)
1. **React error #310 / blank page on navigation.** `App.tsx` called each page as a plain function (`view(props)`), so page hooks ran inside `App`. Switching pages changed the hook count and React aborted. Pages are now rendered as `<View />`.
2. **`/api/scans` 404.** The code read `VITE_API_BASE`, but Vercel had `VITE_API_BASE_URL`. The variable was empty, so the site called `https://<vercel-site>/api/scans`, which doesn't exist. The code now reads `VITE_API_BASE_URL`, and a Vercel build **fails with a clear message** if it is missing.
3. **Preview URLs** (e.g. `metricheck-jv5pmquex-metricheck-ai.vercel.app`) were not allowed by CORS. Use `CORS_ORIGIN_REGEX` (below), or test on the production URL.

## Step 1: push the code
Replace your GitHub repository contents with this folder (keep the same repo so Vercel and Render redeploy automatically).
```bash
git add -A && git commit -m "Fix navigation crash, API URL, persistence, rules CRUD" && git push
```

## Step 2: database (needed for data to survive restarts)
Render free web services lose local files on every restart, redeploy **and 15-minute spin-down**, so SQLite alone is not durable there. Use PostgreSQL:
- **Render Postgres:** Render > New > Postgres > plan Free, same region as the backend. Copy its **Internal Database URL**. Free Render Postgres **expires 30 days after creation** (14-day grace period to upgrade), so recreate it or upgrade before your review/viva date.
- **Or** any other PostgreSQL provider: paste its connection string. `postgres://` and `postgresql://` both work. Use SSL settings your provider gives (e.g. `?sslmode=require`).

Tables are created automatically on first start. The 5 demo rules are seeded once.

## Step 3: backend on Render (update the EXISTING service so the URL stays the same)
Render > `metricheck-ai` service > **Settings**:

| Setting | Value |
|---|---|
| Language / Runtime | **Docker** |
| Root Directory | `backend` |
| Dockerfile Path | `backend/Dockerfile` (if the field already shows `backend/` as a fixed prefix, enter `./Dockerfile`) |
| Docker Build Context | `backend` (or `.` if prefixed by `backend/`) |
| Docker Command | leave empty (uses the Dockerfile `CMD`) |
| Health Check Path | `/api/health` |
| Instance type | Free is fine (expect ~1 minute cold start after 15 min idle) |

**Environment** tab:

| Key | Example value | Required |
|---|---|---|
| `CORS_ORIGINS` | `https://metricheck-ai.vercel.app` | yes |
| `CORS_ORIGIN_REGEX` | `^https://metricheck(-ai)?-[a-z0-9]+-metricheck-ai\.vercel\.app$` | only if you open Vercel preview links |
| `DATABASE_URL` | `postgresql://user:pass@host:5432/db` | yes for durable data |
| `MAX_UPLOAD_MB` | `8` | no (default 8) |
| `ADMIN_TOKEN` | a long random string | no; if set, adding/editing/deleting rules needs it |

Remove `PYTHON_VERSION` (not used by Docker). Save and deploy. When it is live, open
`https://metricheck-ai-y4c6.onrender.com/api/health`. You should see
`"storage":"postgresql"` and `"ocr_available":true`.

New setup instead? Render > New > Blueprint > pick the repo: `render.yaml` creates a Docker service **and** a free Postgres database. The URL will be different, so update `VITE_API_BASE_URL` to match.

Keeping the old Python runtime (no Docker) also works, but real OCR will be unavailable (uploads return 503 and the Scan page says so). In that case use Build Command `pip install -r requirements.txt` and Start Command `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.

## Step 4: frontend on Vercel
Project > **Settings**:

| Setting | Value |
|---|---|
| Root Directory | `frontend` |
| Framework Preset | Vite |
| Install Command | default (`npm install`; uses `package-lock.json`) |
| Build Command | `npm run build` |
| Output Directory | `dist` |

**Environment Variables:** add `VITE_API_BASE_URL` = `https://metricheck-ai-y4c6.onrender.com` (no trailing slash, no `/api`) for **Production and Preview**. Delete any old `VITE_API_BASE` variable.

Then **Deployments > latest > Redeploy** (untick "Use existing build cache"). Vite bakes the variable in at build time, so changing it always needs a redeploy.

## Step 5: verify after deploying (5 minutes)
1. Open `/api/health` on the backend: `status ok`, `storage postgresql`, `ocr_available true`.
2. Open https://metricheck-ai.vercel.app, then press F12 > Console. There should be no red errors.
3. Network tab: requests go to `metricheck-ai-y4c6.onrender.com/api/...` with status 200, not to the vercel.app domain.
4. Click all 8 sidebar items twice. Every page should show its heading, with no blank page.
5. Dashboard > **Load 3 demo scans**: the stats change to 3.
6. Scan Product: upload a clear photo of a label. The result shows **Real OCR**, extracted fields and checks.
7. Compliance Results > **Download CSV**: the file opens in Excel with the checks.
8. Listing Comparison: pick a scan, type a different MRP, then **Compare**. You should see a "Potential discrepancy" row.
9. Human Review: pick an item, save a decision. It appears under "History for this item".
10. Rule Management: add a rule, toggle one off, run a demo scan, and confirm the change applies.
11. Press F5 on a results page: the same scan reopens. Wait 20 minutes (server sleeps), reload: the scans are still there (needs `DATABASE_URL`).

## Limits to state honestly in your report/viva
- **Rules are demonstration rules**, not verified Legal Metrology requirements. The "Reference" field is user-entered and unverified.
- **OCR** is Tesseract with simple preprocessing. Blurry, curved or glossy labels will produce misses. Those become "Flagged"/"Needs Human Review", never "Passed".
- **No login.** Anyone with the link can scan, review and (unless `ADMIN_TOKEN` is set) change rules. Reviewer identity is not recorded.
- **Free-tier hosting:** ~1 minute cold start after 15 minutes idle. Free Render Postgres expires after 30 days.
- **PDF export** is not implemented; CSV is.
