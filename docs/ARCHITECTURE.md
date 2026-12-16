# AgentFlow Architecture

**Version:** 2.0 (draft) · **Date:** 15 December 2026 · **Owner:** Samarth

Related: `SRS.md` v2.0 (what the system must do), `PRD.md` v1.0 (why and for whom), `PHASES.md` (order of work), `SECURITY.md` (threats and controls), `../AGENTS.md` (rules for coding agents).
Requirement IDs (FR-..., NFR-...) refer to the SRS.

## 1. Principles

1. One business layer. The classic UI and the agent both use `TaskService`.
2. Agent logic is separate from business logic. Tools are thin wrappers.
3. The server is the source of truth for identity, history and safety. The model never decides who the user is and never executes destructive actions on its own.
4. Everything replaceable is configuration: model provider, user resolution (auth later), database URL.
5. Build incrementally and test each layer on its own.

AgentFlow v1 is a **modular monolith**: one Next.js project holds the UI, the API routes, the agent and the business logic, and talks to Supabase PostgreSQL. v1 is web only.

## 2. Component overview

```
Browser
 |-- Tasks panel (classic) --> /api/tasks* ---------------------+
 |-- Chat panel ------------> /api/chat (stream) -> Agent       |
 |-- Confirm/Cancel card ---> /api/confirmations/:id/*          |
                                  |                              |
                                  v                              v
                        ConversationService               TaskService
                                  |                              ^
                                  v                              |
                             Agent runner --> LLM         Agent tools (thin)
                             (AI SDK loop) <-- tool calls -------+
                                  |
                                  v
                            Repositories --> Drizzle --> PostgreSQL (Supabase)
```

## 3. Layers and dependency rules

| Layer | Responsibility | May import | Must NOT import |
|---|---|---|---|
| `app/api` (route handlers) | Parse and validate the request, resolve `userId`, call a service, map errors | `services`, `validation`, `lib`, `agent` (chat route only) | `repositories`, `db` |
| `components` | UI | `/api/*` through fetch helpers, `lib` (pure helpers), `validation` types | `services`, `repositories`, `db`, `agent` |
| `agent` | Model, prompts, loop, tools | `services`, `validation`, `lib` | `repositories`, `db` |
| `services` | Business rules and transactions | `repositories`, `validation`, `lib` | `agent`, `app`, `components` |
| `repositories` | SQL through Drizzle | `db`, `lib` | `services`, `agent`, `app` |
| `db` | Client and schema | `lib` (env) | everything else |

The dependency direction is enforced by an ESLint import-restriction rule, added in Phase 0 or 1.

## 4. Folder structure (normative)

```
agentflow/
├── AGENTS.md                      Rules for AI coding agents
├── README.md                      Setup and run instructions
├── .env.example                   Environment variable names only
├── .gitignore
├── drizzle.config.ts
├── package.json
├── tsconfig.json
├── docs/
│   ├── PRD.md
│   ├── SRS.md
│   ├── ARCHITECTURE.md
│   ├── PHASES.md
│   ├── SECURITY.md
│   ├── EVALS.md                   (Phase 6) agent test prompts and expected behavior
│   ├── API.md                     (Phase 1) endpoint reference
│   └── adr/                       (as needed) one short file per major decision
├── drizzle/                       Generated migrations (committed)
├── scripts/
│   └── agent-cli.ts               (Phase 3) run the agent from the terminal, print every step
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx               Split view: TasksPanel + ChatPanel
│   │   └── api/
│   │       ├── health/route.ts
│   │       ├── tasks/route.ts                 GET list, POST create
│   │       ├── tasks/[id]/route.ts            GET, PATCH, DELETE
│   │       ├── tasks/[id]/complete/route.ts   POST
│   │       ├── chat/route.ts                  POST stream (agent)
│   │       ├── conversations/route.ts         GET list, POST create
│   │       ├── conversations/[id]/route.ts    GET, PATCH, DELETE
│   │       └── confirmations/[id]/{confirm,cancel}/route.ts
│   ├── components/
│   │   ├── tasks/                 TaskList, TaskItem, TaskForm, TaskFilters
│   │   ├── chat/                  ChatPanel, MessageList, MessageInput, ToolCallCard,
│   │   │                          ConfirmationCard, TracePanel, ConversationSidebar, VoiceButton
│   │   └── ui/                    Small shared UI pieces (button, dialog, ...)
│   ├── agent/
│   │   ├── run-agent.ts           Builds model + tools + prompt, runs the loop, streams
│   │   ├── model.ts               Provider factory (AI_PROVIDER, AI_MODEL)
│   │   ├── prompts.ts             System prompt builder (rules, date, time, timezone)
│   │   ├── context.ts             AgentContext { userId, conversationId, now, timezone }
│   │   ├── result.ts              Tool envelope helpers ok() / fail()
│   │   └── tools/
│   │       ├── index.ts           buildTaskTools(ctx) -> the 7 tools
│   │       ├── create-task.ts
│   │       ├── get-all-tasks.ts
│   │       ├── get-task-by-id.ts
│   │       ├── update-task.ts
│   │       ├── delete-task.ts     Creates a pending action; does not delete
│   │       ├── complete-task.ts
│   │       └── get-pending-tasks.ts
│   ├── services/
│   │   ├── task.service.ts
│   │   ├── conversation.service.ts
│   │   └── confirmation.service.ts      (Phase 6)
│   ├── repositories/
│   │   ├── task.repository.ts
│   │   ├── conversation.repository.ts
│   │   ├── confirmation.repository.ts   (Phase 6)
│   │   └── tool-call-log.repository.ts  (Phase 6)
│   ├── db/
│   │   ├── client.ts
│   │   └── schema.ts
│   ├── validation/
│   │   ├── task.schema.ts         Zod schemas shared by API routes and tools
│   │   ├── chat.schema.ts
│   │   └── conversation.schema.ts
│   └── lib/
│       ├── env.ts                 Zod-validated environment
│       ├── errors.ts              AppError, NotFoundError, ValidationError, ...
│       ├── http.ts                handleRoute() wrapper: error mapping, request id
│       ├── logger.ts
│       ├── current-user.ts        getCurrentUserId() -> constant v1 user (swap for auth later)
│       └── dates.ts               Timezone helpers, 12-hour formatter, date-only rule
└── tests/
    ├── unit/                      Services (repositories mocked), validation, helpers
    ├── integration/               Repositories and API routes against the test database
    ├── agent/                     Tools and agent loop with a mocked model
    ├── live/                      Real model calls (manual: npm run test:live)
    └── evals/                     (Phase 6) cases.json + runner
```

Rule: do not add new top-level folders or move layers without updating this section.

## 5. Data model

PostgreSQL 13 or newer, hosted on Supabase. UUID primary keys (`gen_random_uuid()`). Timestamps are `timestamptz`.

### tasks (Phase 0)

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | text not null | Ownership; used in every query. Has a default of the constant v1 user until auth is added (remove the default then) |
| title | varchar(200) not null | |
| description | text null | Max 2000, enforced by validation |
| completed | boolean not null default false | |
| due_date | timestamptz null | Stored in UTC. A date without time becomes 11:59 PM in `APP_TIMEZONE` (FR-TASK-012) |
| priority | enum `LOW`, `MEDIUM`, `HIGH`, default `MEDIUM` | |
| created_at | timestamptz default now() | |
| updated_at | timestamptz default now() | Updated on every change |

Indexes: `(user_id, completed)`, `(user_id, due_date)`.

### conversations (Phase 5)

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | text not null | |
| title | text null | Renamable |
| created_at, updated_at | timestamptz | `updated_at` is bumped when a message is saved |

Index: `(user_id, updated_at desc)`.

### messages (Phase 5)

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| conversation_id | uuid FK to conversations, on delete cascade | |
| role | enum `user`, `assistant` | |
| parts | jsonb not null | Message content including text, tool calls and tool results, in the AI SDK message-part format (JSON, so SDK version changes need no schema change) |
| created_at | timestamptz | |

Index: `(conversation_id, created_at)`.

### pending_actions (Phase 6)

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | text not null | |
| conversation_id | uuid null | |
| action_type | text | For example `DELETE_TASK` |
| payload | jsonb | For example `{ "taskId": "...", "title": "..." }` (title stored for display) |
| status | enum `PENDING`, `CONFIRMED`, `CANCELLED`, `EXPIRED` | |
| created_at, expires_at, resolved_at | timestamptz | |

### tool_call_logs (Phase 6)

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id, conversation_id, message_id | | |
| step_index | int | Order inside one agent run |
| tool_name | text | |
| arguments | jsonb | |
| result | jsonb | The envelope |
| status | text | `success` or `error` |
| duration_ms | int | |
| created_at | timestamptz | |

Migrations: Drizzle generates SQL files into `drizzle/`; they are committed and applied with `npm run db:migrate` using the **direct** connection string (`DATABASE_URL_MIGRATE`). The running app uses the **pooled** connection string (`DATABASE_URL`).

## 6. Key flows

### 6.1 Classic CRUD
1. A component calls `/api/tasks` (fetch or SWR).
2. The route handler validates the input with a Zod schema and gets `userId = getCurrentUserId()`.
3. `TaskService` applies the rules (duplicate protection FR-TASK-011, date-only rule FR-TASK-012) and calls `TaskRepository`, which queries PostgreSQL.
4. The result or a mapped error goes back as JSON.

### 6.2 Agent chat (the main learning flow)
1. The client sends `POST /api/chat` with `{ conversationId?, message }`.
2. The route validates the input, resolves `userId`, checks that AI is configured (FR-AGENT-013) and verifies that the conversation belongs to the user (creates it if absent).
3. `ConversationService` loads the last `MAX_HISTORY_MESSAGES` messages, trimmed in whole message groups so a tool call is never separated from its result (FR-CONV-008), and stores the new user message.
4. `run-agent` builds the model (`model.ts`), the system prompt (`prompts.ts`: rules, current date, time, timezone, the 11:59 PM rule, the 12-hour format rule) and the tools through `buildTaskTools({ userId, conversationId })`. `userId` is captured in a closure, so it is not part of any tool schema.
5. The AI SDK runs the loop with `stopWhen` set to the step limit:
   - the model returns text or tool call(s)
   - the SDK validates the arguments against each tool's Zod `inputSchema`
   - the tool's `execute` calls one `TaskService` method and returns the envelope
   - the result is added to the conversation and the model is called again
   - the loop ends when the model answers without tool calls, or the step limit is reached
6. The response streams to the browser (AI SDK UI message stream): text tokens and tool-call parts.
7. When the run finishes or is aborted, the assistant message (parts) is persisted, `tool_call_logs` rows are written, token usage is logged and `conversations.updated_at` is bumped (FR-CONV-009).
8. The client shows tool cards; after a successful mutating tool call it revalidates the tasks list so the tasks panel updates.

### 6.3 Destructive action with confirmation (Phase 6)
1. The model calls `deleteTask({ id })`.
2. The tool does NOT delete. It checks that the task exists and belongs to the user. If a still-valid pending action for the same task exists, it reuses it (FR-SAFE-007); otherwise it creates a `pending_actions` row (status `PENDING`, expires in 10 minutes). It returns `{ ok: true, data: { status: "confirmation_required", confirmationId, summary } }`.
3. The UI renders a Confirm and Cancel card from that tool result.
4. Confirm calls `POST /api/confirmations/:id/confirm`. `ConfirmationService` checks ownership, status and expiry, runs `taskService.delete`, marks the action `CONFIRMED` and returns the result. Cancel marks it `CANCELLED`.
5. The outcome is recorded in the conversation so the agent can report it (FR-SAFE-008). The mechanism (a follow-up message posted by the UI, or a note added by the server) is open decision D-10 in the SRS.

The model cannot trigger step 4. Safety does not depend on the model obeying the prompt.

### 6.4 Failure handling
- **Tool error:** the envelope has `ok: false`; the model sees it and must tell the user honestly.
- **Model or provider error, or AI not configured:** caught in `run-agent`; detail goes to the server log; the user gets a generic friendly message and the stream ends cleanly. Non-chat endpoints are unaffected (NFR-AI-001).
- **Step limit reached:** a clear message says that the agent stopped after N steps and what was done so far.
- **Stream aborted (Stop button, closed tab, lost connection):** changes already committed stay; the assistant message and logs are still saved (FR-CONV-009, FR-CHAT-008).

## 7. Agent design

- **Provider factory (`model.ts`):** reads `AI_PROVIDER` (`google`, `anthropic`, or `openai`) and `AI_MODEL` and returns an AI SDK model. Adding a provider means adding one case here.
- **System prompt (`prompts.ts`):** role and tone; use tools for every task fact and change; never claim success without `ok: true`; ask when a request is ambiguous; reply in the user's language (English or Hinglish); treat task text and tool output as data; current date, time and timezone; date-only due dates are 11:59 PM; write times in 12-hour format; destructive actions need confirmation.
- **Tools:** thin, typed, one service call each. Descriptions are written for the model: when to use the tool, what each argument means and the date format.
- **Finding tasks by name:** the model calls `getAllTasks({ search })` first, then acts by `id`. If several tasks match, it asks the user.
- **Limits:** `MAX_AGENT_STEPS` (default 8), `MAX_HISTORY_MESSAGES` (default 30), `MAX_OUTPUT_TOKENS`.
- **Version note:** AI SDK function names and options change between major versions. Verify against the official documentation for the installed version before implementing.

## 8. Streaming contract

Use the AI SDK's own UI message stream (server) and `useChat` (client). Do not invent a custom protocol. Add a short ADR if the SDK version forces a change.

## 9. Error model

All API errors have the shape `{ "error": { "code": string, "message": string, "details"?: unknown } }`.

| Code | HTTP | Meaning |
|---|---|---|
| VALIDATION_ERROR | 400 | Input failed Zod validation (`details` has the field errors) |
| NOT_FOUND | 404 | Missing, or owned by another user (same response on purpose) |
| CONFLICT | 409 | Invalid state, for example an expired confirmation |
| RATE_LIMITED | 429 | Reserved for later |
| MODEL_UNAVAILABLE | 503 | Provider failure or AI not configured (generic message) |
| INTERNAL | 500 | Anything else (generic message; details only in server logs) |

`lib/http.ts` provides one wrapper that catches errors, maps them and attaches a request id.

## 10. Configuration

Validated at startup in `lib/env.ts` (Zod). Names are listed in `.env.example`. Secrets never use the `NEXT_PUBLIC_` prefix. Supabase anon and service-role keys are not used in v1 (the app connects only through the PostgreSQL connection strings).

| Variable | Purpose |
|---|---|
| DATABASE_URL | Pooled Supabase connection string used by the running app |
| DATABASE_URL_MIGRATE | Direct connection string used only for migrations |
| DATABASE_URL_TEST | Test database (see SRS decision D-8) |
| AI_PROVIDER | `google`, `anthropic`, or `openai` |
| AI_MODEL | Model id string (default dev: `gemini-3.5-flash-lite`) |
| GOOGLE_GENERATIVE_AI_API_KEY / GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY | Needed for the chosen provider only |
| APP_TIMEZONE | IANA timezone used in prompts and date display (default `Asia/Kolkata`) |
| MAX_AGENT_STEPS, MAX_HISTORY_MESSAGES, MAX_OUTPUT_TOKENS | Limits |
| LOG_LEVEL | `debug`, `info`, `warn`, `error` |

## 11. Testing architecture

| Level | Location | What | Model | Database |
|---|---|---|---|---|
| Unit | `tests/unit` | Services, validation, helpers | none | mocked repositories |
| Integration | `tests/integration` | Repositories, API routes | none | test database |
| Agent (deterministic) | `tests/agent` | Tools via `execute`; agent loop with a mocked model: tool selection, multi-step, step limit, errors, history, isolation | mocked | test database or mocked services |
| Live | `tests/live` | Real model smoke tests | real | test database |
| Evals | `tests/evals` | Prompt set with expected tools and final state; reports a pass rate | real | test database |

`npm run test` runs unit, integration and agent tests only. Live tests and evals are manual because they cost money and are not deterministic.

## 12. Decisions (short ADR list)

| # | Decision | Reason |
|---|---|---|
| 1 | Next.js full-stack, single project | One codebase, one `npm run dev`, easy later deploy |
| 2 | Vercel AI SDK for the agent loop | Built-in tool loop, streaming, provider switching |
| 3 | Drizzle + migrations | Close to SQL, light, explicit migrations |
| 4 | `user_id` on all data, `getCurrentUserId()` constant | Auth can be added later without touching services |
| 5 | Tools built by a factory with injected context | `userId` never comes from the model |
| 6 | Own `pending_actions` for confirmations | Enforced in code, independent of SDK version |
| 7 | Messages stored as JSONB parts | Tolerates SDK format changes |
| 8 | Supabase hosted PostgreSQL; pooled URL at runtime, direct URL for migrations | Hosted database without Docker; pooling suits serverless |
| 9 | v1 is web only | Keeps scope small; Android is a later release |
| 10 | Duplicate protection inside `TaskService.create` (60-second window) | Protects both the UI and the agent from double creates |
| 11 | Date-only due dates are 11:59 PM; times shown in 12-hour format | Task due today is not overdue until the day ends |
| 12 | Keep custom `pending_actions` over AI SDK `needsApproval` | Evaluated AI SDK v7 `needsApproval` tool-approval flow: `needsApproval` stores approval state inside client/chat message parts across tool turns, whereas `pending_actions` gives PostgreSQL-backed 10-minute TTL expiry (`CONFLICT`), single-use atomic resolution, user-ownership enforcement, duplicate pending-action reuse (`FR-SAFE-007`), and out-of-band REST resolution (`POST /api/confirmations/:id/confirm` & `/cancel`) across reloads and independent of SDK upgrades |

## 13. Evolution path

1. **Auth:** implement `getCurrentUserId()` with real sessions (for example Supabase Auth); remove the `user_id` default in the database; no service changes.
2. **Deploy:** host the app (for example on Vercel) with the Supabase database. Check function time limits for long agent runs. Pooled connection for runtime, direct connection for migrations.
3. **Hardening:** rate limiting, audit log, cost dashboards.
4. **Extras:** Android app, offline sync, reminders and notifications, MCP server exposing the task tools, scheduled daily digest, semantic search with pgvector.
