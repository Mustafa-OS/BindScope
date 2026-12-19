# Running it somewhere other than this laptop

Two targets, and they are not equivalent. Read the first paragraph before
choosing.

The lab plan runs a 4-billion-parameter fine-tune on the local GPU. No
serverless host will do that, so **Vercel can only ever serve the interface**,
pointed at a backend running somewhere with a GPU. Electron keeps everything on
one machine, which is why it is the honest demo.

## Electron — the full product

```bash
cd frontend && npm run build && cd ..
npx electron electron/main.js
```

It starts `uvicorn backend.app:app` itself, waits for `/health`, then opens the
window. Environment:

| Variable | Effect |
| --- | --- |
| `BIOSENSOR_PORT` | backend port, default 8000 |
| `BIOSENSOR_PYTHON` | interpreter; defaults to `.venv/bin/python` if present |
| `BIOSENSOR_NO_SPAWN` | set when a backend is already running |

To package, add `electron-builder` and point it at `electron/main.js`. Note the
installer does **not** carry the 9GB base model — first run downloads it from
Hugging Face, so a packaged build needs a network on first use or the cache
copied alongside it.

## Vercel — the interface only

`vercel.json` builds `frontend/` and serves `frontend/dist`. Two things must be
set or it will load and then fail every request:

1. **`VITE_API`** — the public origin of a running backend. The default is
   `http://127.0.0.1:8000`, which is meaningless to someone else's browser.
2. **The CSP in `frontend/index.html`** — `connect-src` lists the localhost
   origins. Add the backend origin or every call is blocked by the browser.

The backend itself needs a host with a GPU and the model weights. Until that
exists, treat a Vercel deployment as a UI preview, and say so rather than
letting someone think the pipeline is live.
