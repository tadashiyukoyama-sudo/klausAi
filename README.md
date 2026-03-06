# Klaus AI (MCP + Railway)

Klaus MCP server with:
- Legacy compatibility endpoints (`/health`, `/status`, `/api/system/*`, `/api/ai/dispatch`)
- Session memory (30 days) for dispatch
- Provider selection via config (`azure|openai|gemini`, sem fallback automatico)
- WhatsApp Master module (`start/stop/restart/status/send`) with persistent auth path

## Local run

Prerequisite: Node 20+

```bash
npm install
npm run dev
```

- API: `http://localhost:8787` (or next free port)
- Panel: `http://localhost:5173`

## Production run (single service)

```bash
npm run build
npm run start
```

In production, Express serves `web/dist` and API on the same process.

## Railway

`railway.json` is included:
- Build: `npm install && npm run build`
- Start: `npm run start:railway`
- Healthcheck: `/health`

### Important runtime settings

- `PORT` provided by Railway
- Persistent volume path for WhatsApp auth: `/data/.wwebjs_auth`

Configure providers and active provider using:
- `GET /api/system/env`
- `POST /api/system/update-env`

## Notes

- `POST /api/ai/dispatch` executes with the provider selected in `klaus-core.activeProvider`.
- `allowTools=true` allows auto-tool execution for `klaus-core.*` safe list.
- WhatsApp message commands from Master:
  - `APROVAR <id>`
  - `RECUSAR <id>`
