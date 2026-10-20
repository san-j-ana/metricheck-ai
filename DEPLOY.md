# Deploying MetriCheck AI (free tiers; verify current limits on each site)
Order matters: backend first (to get its URL), then frontend, then back to the backend to allow the frontend's URL.

1. Push this folder to a new GitHub repository (github.com > New repository > upload or `git push`).
2. Backend on Render (render.com): sign in with GitHub > New > Blueprint > pick the repo > Apply. It reads `render.yaml`.
   When asked for CORS_ORIGINS, put `https://temp.example` for now. Wait for "Live", then open `https://<service>.onrender.com/api/health` -> {"status":"ok"}.
3. Frontend on Vercel (vercel.com): sign in with GitHub > Add New > Project > pick the repo > set Root Directory to `frontend`.
   Under Environment Variables add `VITE_API_BASE` = your Render URL (no trailing slash). Deploy.
4. Back in Render > metricheck-api > Environment: set `CORS_ORIGINS` to your Vercel URL (e.g. https://metricheck.vercel.app). Save; it redeploys.
5. Open the Vercel URL on your iPhone. Share that link.

Limits you should expect: the free Render service sleeps after inactivity (first request can take ~30-60 s); data is in memory and resets on restart or redeploy; PostgreSQL is NOT wired in yet. Real OCR is off on the default build (demo samples still work). To enable it, switch the Render service to `runtime: docker` using `backend/Dockerfile`, then confirm an upload no longer returns 503.
No login yet: anyone with the link can run scans and record review decisions. Rules are read-only (no edit endpoint exists). Do not put real personal data in the demo.
