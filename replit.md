# TermuxHost

A self-hostable mini-Render/Railway backend platform designed to run on Android via Termux + Neon PostgreSQL. Manage, deploy, and monitor Node.js and Python projects from a browser dashboard.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080)
- `pnpm --filter @workspace/dashboard run dev` — run the dashboard (port 23183)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- Required env: `DATABASE_URL` — Postgres connection string
- Required env: `JWT_SECRET` (or falls back to `SESSION_SECRET`) — JWT signing key
- Optional env: `PROJECTS_DIR` — directory to store project files (default: `./projects-data`)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 + pino logging
- DB: PostgreSQL (pg / node-postgres directly, no ORM)
- Auth: JWT (`jsonwebtoken`) + bcryptjs
- Process manager: child_process.spawn (manages Node.js + Python subprocesses)
- WebSocket: `ws` library for live log streaming
- Rate limiting: `express-rate-limit`
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Frontend: React + Vite + shadcn/ui (dark terminal theme, hacker green accents)
- Build: esbuild (CJS bundle)

## Where things live

- `lib/api-spec/` — OpenAPI specification (source of truth for all API contracts)
- `lib/api-zod/` — Generated Zod schemas for server-side validation
- `lib/api-client-react/` — Generated React Query hooks + custom fetch client
- `artifacts/api-server/src/` — Express API server
  - `db/pool.ts` — pg connection pool
  - `db/migrate.ts` — SQL migrations (runs on startup)
  - `middleware/authMiddleware.ts` — JWT + API key auth
  - `middleware/rateLimiter.ts` — global + auth-specific rate limits
  - `services/processManager.ts` — spawn/stop/restart Node.js and Python projects
  - `services/logStore.ts` — in-memory + DB log persistence
  - `services/systemStats.ts` — CPU/memory/uptime metrics
  - `ws/logSocket.ts` — WebSocket server for live log streaming
  - `routes/` — Express route handlers (auth, projects, files, stats)
- `artifacts/dashboard/src/` — React dashboard
  - `pages/login.tsx` — JWT login page
  - `pages/dashboard.tsx` — system stats overview
  - `pages/projects/` — project list + project detail (logs, files, env)
  - `pages/settings.tsx` — API key management

## Architecture decisions

- **No ORM**: Uses `pg` directly with raw SQL for simplicity on Termux/minimal environments
- **JWT tokens stored in localStorage**: Works for self-hosted deployments; not suitable for shared/public hosting
- **First-user auto-register**: The very first registration succeeds; subsequent registrations are blocked (admin must create users manually or extend the route)
- **In-memory log buffer**: 500 lines per project in-memory, plus DB persistence. Live WebSocket streams from in-memory buffer
- **Single-user process isolation**: Each project gets its own child process; pm2 not used to keep Termux dependencies minimal
- **Base64 file upload**: Files are uploaded as base64 JSON instead of multipart/form-data for easier API tooling

## Product

- **Dashboard**: real-time CPU, memory, uptime metrics (5s polling)
- **Projects**: create Node.js or Python projects, upload/edit files in browser, manage `.env` variables
- **Process manager**: start / stop / restart subprocesses; npm/pip deps auto-installed on first start
- **Live logs**: WebSocket-streamed terminal output with color coding by log level
- **API keys**: create and revoke API keys (SHA-256 hashed in DB); usable for WebSocket auth

## User preferences

- Self-hostable on Android (Termux) + Neon PostgreSQL
- Minimal external dependencies
- Terminal/hacker aesthetic: dark background, hacker green primary color, monospace fonts

## API Usage (from any website)

**Base URL:** `https://cattail-automated-lurch.ngrok-free.dev/api`

### Authentication

**Register** (first user only — subsequent users blocked by default)
```js
POST /api/auth/register
Content-Type: application/json
{ "username": "you", "password": "yourpass", "email": "you@gmail.com" }
// → { token, user }
```

**Login**
```js
POST /api/auth/login
Content-Type: application/json
{ "username": "you", "password": "yourpass" }
// → { token, user }
```

**All other routes require:**
```
Authorization: Bearer <token>
```

### Projects
```js
GET    /api/projects                        // list all
POST   /api/projects                        // create — { name, runtime: "nodejs"|"python", entryPoint }
GET    /api/projects/:id                    // get one
DELETE /api/projects/:id                    // delete
POST   /api/projects/:id/start              // start
POST   /api/projects/:id/stop               // stop
POST   /api/projects/:id/restart            // restart
GET    /api/projects/:id/logs?limit=100     // logs
GET    /api/projects/:id/env                // get env vars
POST   /api/projects/:id/env                // set env vars — { KEY: "value" }
```

### Files
```js
GET  /api/projects/:id/files?path=/             // list files
GET  /api/projects/:id/files/read?path=/file.js // read file → { path, content, encoding }
POST /api/projects/:id/files/write              // write — { path, content }
POST /api/projects/:id/files/upload             // upload base64 — { path, content, encoding: "base64" }
```

### Terminal
```js
POST /api/projects/:id/terminal/exec     // { command, timeout? } → { output, stderr }
POST /api/projects/:id/terminal/install  // { packages: ["express"], runtime: "nodejs" }
```

### System
```js
GET /api/stats    // { cpu, memoryUsed, memoryTotal, memoryPercent, uptime, projectCount, runningCount }
GET /api/healthz  // { status: "ok" } — no auth needed
```

### API Keys (alternative to JWT)
```js
GET    /api/auth/apikeys       // list keys
POST   /api/auth/apikeys       // create — { name } → { key: "txh_..." }
DELETE /api/auth/apikeys/:id   // revoke
// Usage: Authorization: ApiKey txh_...
```

### Quick JS example
```js
const API = "https://cattail-automated-lurch.ngrok-free.dev/api";

async function login(username, password) {
  const res = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  });
  const { token } = await res.json();
  return token;
}

async function getProjects(token) {
  const res = await fetch(`${API}/projects`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return res.json();
}
```

### WebSocket (live logs)
```js
const ws = new WebSocket(
  "wss://cattail-automated-lurch.ngrok-free.dev/api/ws/logs/PROJECT_ID?token=JWT_TOKEN"
);
ws.onmessage = (e) => console.log(JSON.parse(e.data));
```

## Gotchas

- Always run codegen after changing the OpenAPI spec: `pnpm --filter @workspace/api-spec run codegen`
- The API server rebuilds on every `dev` restart (esbuild is fast ~300ms)
- `DATABASE_URL` must be set before starting the API server
- WebSocket connections use `/api/ws/logs/:projectId?token=<jwt>` — token in query string for browser WS clients
- Project files are stored in `PROJECTS_DIR/<projectId>/` — back this up separately from the DB

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
