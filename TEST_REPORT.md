# Test report (28 Oct 2026)

All results below were produced by actually running the commands, on a clean extraction of this ZIP. Environment: Linux, Python 3.12.3, Node 22.23.4, npm 10.9.9, Tesseract 5.3.4, PostgreSQL (local), Chromium via Playwright.

## Root causes confirmed
| Symptom (your screenshots) | Root cause | Evidence |
|---|---|---|
| `Minified React error #310`, blank page after clicking a section | `App.tsx` called pages as functions (`view(props)`), so page hooks ran inside `App` and the hook count changed between pages | Original build reproduced the blank page in Chromium. The new navigation test fails on the original code with "Rendered more hooks than during the previous render" and passes on the fixed code |
| `/api/scans` 404 | Code read `VITE_API_BASE`; Vercel had `VITE_API_BASE_URL`, so requests went to the Vercel domain | Building the original source without that variable produces `index-BnNsi_xj.js`, the exact bundle name in your console screenshot |
| Dashboard showed "No scans yet" during the error | No loading/error state | Fixed; e2e step 11 checks it |

## Results
| Check | Command | Result |
|---|---|---|
| Backend tests, SQLite | `cd backend && pytest` | **33 passed** |
| Backend tests, PostgreSQL | `DATABASE_URL=postgresql://... pytest` | **32 passed, 1 skipped** (SQLite-only restart test) |
| Real OCR upload (Tesseract) | included in the backend tests and e2e | **passed** (MRP "1,250.00" read correctly) |
| Frontend type check + production build | `npm ci && npm run build` | **passed** |
| Frontend regression tests | `npm test` | **5 passed** |
| Vercel build guard | `VERCEL=1 npm run build` without the variable | **fails with a clear message** (as intended); with the variable it builds |
| Browser end-to-end (production build to real backend, cross-origin, PostgreSQL) | `node e2e/e2e.cjs http://localhost:4173/` | **29 passed, 0 failed**, no console errors, no server tracebacks |
| Data survives backend restart | restart uvicorn, `GET /api/scans` | **passed** (5 scans + review kept, SQLite) |
| CORS | backend tests | production origin and preview origin allowed; `evil.vercel.app` and look-alike domains rejected |

The e2e run covered: dashboard, all 8 sections twice, demo scans, invalid file, real OCR upload, results, refresh, history search/open, CSV download and content, listing comparison (incl. 0.2 kg = 200 g), human review (validation + save), rule add/edit/disable/delete and its effect on new scans, API-down error + retry.

## Not verified (could not be done from this environment)
- **Your live Vercel/Render deployments.** This sandbox cannot reach onrender.com or vercel.app, and I have no access to your accounts. Nothing has been deployed or changed there.
- **`docker build` of `backend/Dockerfile`.** Docker Hub is blocked here, so the base image could not be pulled. The same Python 3.12, Tesseract and pinned packages were tested outside Docker.
- **Real phone photos of product labels.** OCR was tested on generated label images. Real photos (glare, curves) will be less accurate.
- Safari/iPhone and Firefox (only Chromium was automated).
