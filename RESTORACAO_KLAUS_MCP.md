# Plano de Restauracao Klaus (MCP)

Base de evidencia usada:
- Runtime atual: `agentos` (MCP)
- Referencia funcional: `Klaus_OS_3.0_RELEASE_PRO_SUPPORT_CMD_SCAN_JARVISLOG.zip`
- Auditorias executadas em `C:\Users\bella\Documents\FABRICA\_restore\diagnostics`

## Diagnostico atual (executado)

### 1) Runtime MCP atual
- API MCP sobe e responde `GET /api/health`.
- Web panel MCP sobe em `http://localhost:5173` com proxy para API.
- Matriz de modulos MCP executada:
  - Funcionando com self-test/config default: `audit-log`, `filesystem`, `memory-vector-stub`, `scheduler`, `template-echo`, `web-scraper-stub`, `web-search-stub`.
  - Sem self-test no design: `memory-kv`.
  - Bloqueados por chave obrigatoria: `llm-openai`, `llm-gemini`, `llm-azure`.

### 2) Gap real vs Klaus 3.0 (zip)
Endpoints do 3.0 auditados no runtime MCP:
- OK: `/health`, `/status`, `/api/system/data`, `/api/system/sync`, `/api/templates/list`, `/api/budgets/decision`
- Nao restaurado: `/api/ai/dispatch` (501)
- Ausente: `/api/system/update-env`, `/api/whatsapp/send`, `/api/templates/upload`, `/api/templates/download/:id`, `/api/budgets/:id/pdf`

## Execucao do plano (fase 1 concluida)

Foi implementado no `agentos`:

1. Modulo MCP novo: `modules/klaus-core/`
   - Tools restauradas da base 3.0:
     - `add_client`
     - `add_budget` (com regra de criar como `Pendente`)
     - `add_transaction`
     - `add_event`
     - `get_finance_summary`
     - `list_recent_clients`
     - `list_templates`
     - `send_template` (retorna indisponivel sem modulo WhatsApp)
     - `decide_budget`
     - `get_data`
     - `set_data`
     - `selfTest`
   - Persistencia local em storage MCP (`klaus/db.json`).

2. Rotas de compatibilidade do Klaus 3.0:
   - Arquivo: `server/src/http/klaus.routes.ts`
   - Rotas ativas:
     - `GET /health`
     - `GET /status`
     - `GET /api/system/data`
     - `POST /api/system/sync`
     - `POST /api/budgets/decision`
     - `GET /api/templates/list`
     - `POST /api/ai/dispatch` (retorno 501 intencional)

3. Integracao no servidor:
   - `server/src/index.ts` agora monta `createKlausCompatRouter(engine)`.

## Proximas fases de restauracao completa

### Fase 2 (Core IA + dispatch)
- Restaurar `POST /api/ai/dispatch` com orquestracao MCP real:
  - rota HTTP -> modulo orquestrador -> tools `klaus-core.*`
  - incluir memoria de sessao de 30 dias conforme especificacao 3.0.

### Fase 3 (WhatsApp Master)
- Criar modulo MCP de entrega WhatsApp:
  - estado QR/ready/message
  - send manual (`/api/whatsapp/send`)
  - aprovacao/recusa por mensagem Master
  - encadear `send_template` para envio real.

### Fase 4 (Templates e PDF)
- Restaurar upload/download de templates:
  - `/api/templates/upload`
  - `/api/templates/download/:id`
- Restaurar geracao de PDF:
  - `/api/budgets/:id/pdf`

### Fase 5 (Config de chaves e suporte)
- Restaurar `/api/system/update-env` e leitura segura de env.
- Restaurar trilha de suporte (`/api/support/*`) em modulo MCP dedicado.
