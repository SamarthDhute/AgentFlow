# AgentFlow — Product Requirements Document (PRD)

**Version:** 1.0 (draft) · **Date:** 15 December 2026 · **Owner:** Samarth\
**Related documents:** AgentFlow SRS v2.0 (what the system must do), ARCHITECTURE.md (how it is built), PHASES.md (order of work), SECURITY.md (threats and controls)

## 1. Overview

AgentFlow is a chat-first personal TODO and productivity application. The user describes what they want in natural language (English or Hinglish), for example "add workout to my schedule tomorrow at 9 AM". An AI agent understands the request, picks an approved tool, and asks the backend to perform the operation. The user can also manage tasks through a normal manual interface, and the app keeps working when AI is disabled or unavailable.

**Core principle:** the AI understands and proposes; the backend validates, authorizes and executes; the database is the source of truth.

## 2. Problem and goals

### 2.1 Problem

Task apps make people fill forms and click through screens for every small change. Natural language is faster, but most AI assistants cannot be trusted to change data safely or to report honestly what they did.

### 2.2 Goals

1. Let the user create, find, change, complete and delete tasks by chatting.
2. Keep a complete manual task manager that works without AI.
3. Make the agent safe: it can never delete data without a real user click, never act as another user, and never claim success after a failure.
4. Make the agent understandable: every tool call is visible as a trace, so the developer can learn how agent engineering works.
5. Keep the system simple enough to build one phase at a time with tests.

### 2.3 Non-goals for v1

- Android or any native mobile app (web only; phone use is through the responsive web app).
- Offline mode and sync, push notifications, reminders and scheduling workers.
- Multi-user collaboration, sharing and teams.
- Real authentication and public deployment.
- File attachments or any file storage.
- Analytics dashboards, calendar sync, recurring tasks, projects and subtasks (optional extensions only).

## 3. Target user and scenarios

**Primary user:** one person managing their own tasks on a laptop or phone browser. No login in v1.\
**Secondary user:** the developer-learner who inspects traces, logs and test results to understand how the agent works.

**Scenarios**

- Quick capture: "kal 5 baje milk lana add kar" creates a task due tomorrow at 5:00 PM.
- Follow-up: "add task call mom" and then "make it high priority" updates the same task.
- Bulk intent: "set all overdue tasks to high priority" runs several tool calls and reports exactly what changed.
- Safe delete: "delete the milk task" shows a Confirm / Cancel card; nothing is deleted until the user clicks Confirm.
- No AI: the user opens the task list, edits a task and completes it with no chat and no API key.

## 4. Product principles

1. **Chat-first, manual always available.** Chat is the main way to work; the manual interface is never second-class and never depends on AI.
2. **Server decides.** Identity, permissions, validation and confirmation are enforced in code, not by prompts.
3. **One business layer.** The manual UI and the agent tools call the same TaskService.
4. **Honest by design.** The agent reports success only after a successful backend result.
5. **Bounded behavior.** Step, history and output limits keep cost and risk predictable.
6. **Incremental.** One phase at a time, each with tests and an approval gate.

## 5. Scope of v1

### 5.1 In scope

- Task management: create, list with filters and sorting, view, update, complete, delete.
- Classic UI: task list, form, filters, search, overdue highlight, delete confirmation, responsive layout.
- Chat agent: streaming replies, seven task tools, clarifying questions, English and Hinglish.
- Conversations: several persistent conversations, switching, renaming, deleting, follow-ups.
- Safety: server-enforced delete confirmation, validation, prompt-injection resistance, limits.
- Observability: tool-call cards, trace view, logs, token usage.
- Voice input and optional speak-back in the browser (late phase).

### 5.2 Future (not v1)

Android app, offline sync, reminders and notifications, real authentication and deployment, rate limiting and audit log, MCP server, scheduled daily digest, semantic search, projects, subtasks, tags, recurring tasks.

## 6. Feature requirements

Priority: **P0** must have for v1, **P1** should have, **P2** optional.

### 6.1 Task management (P0)

- Create a task with title (required), description, due date, priority (LOW, MEDIUM, HIGH; default MEDIUM).
- List tasks with status, priority and due-date filters, text search and sorting.
- View, update (partial), complete (repeatable without error) and delete a task.
- Every operation is limited to the current user's own tasks.

### 6.2 Classic UI (P0)

- Task list with title, priority, due date and completed state; loading, empty and error states.
- Create, edit, complete and delete without AI; delete asks for confirmation.
- Overdue pending tasks are highlighted (P1); layout works from 360 px width and is keyboard accessible.

### 6.3 Chat agent (P0)

- User sends a message and sees a streamed reply, with a stop button and retry on error.
- Agent understands intent and extracts task details, then calls tools instead of inventing facts.
- Agent finds a task by name through search before acting on it; asks the user when several tasks match.
- Agent replies in the language the user writes in (English or Hinglish).
- Each tool call is shown as a card with name, arguments, status and result summary.
- After a change made by the agent, the task list refreshes automatically.

### 6.4 Conversations and memory (P0)

- Several conversations exist at once, newest activity first; create, switch, rename and delete (with confirmation).
- Messages, including tool calls and results, are saved and survive a reload.
- Only a bounded recent window of messages is sent to the model; conversations never leak into each other.
- Chat history is context, not truth: the agent reads current task data before acting.

### 6.5 Safety and confirmation (P0)

- The model has no tool that deletes directly. Deleting creates a pending action that expires, is single-use and belongs to the user.
- Only a user click on Confirm, through a separate endpoint, executes the delete.
- Task text and tool output are treated as data, never as instructions.
- Errors shown to the user are friendly; internal details and secrets never reach the client.

### 6.6 Trace and observability (P1)

- A trace view of one agent run: ordered steps, tool calls, arguments, results, duration and token usage.
- Structured logs with a request id; every tool call is recorded.

### 6.7 Voice (P1, last phase)

- Mic button turns speech into text in the chat input (English India or Hindi); auto-send is off by default.
- Optional spoken replies; the button degrades gracefully on unsupported browsers.

### 6.8 Optional extensions (P2)

Today and Upcoming views, bulk select, trash and undo, tags, subtasks. Each needs a migration, service, API, UI, tests and an update to the SRS.

## 7. Product rules (decided)

| Topic | Rule |
| --- | --- |
| Platform | v1 is web only; Android is a later release |
| Stack | Next.js (App Router), TypeScript, Vercel AI SDK, Zod, Drizzle, PostgreSQL |
| Database | Supabase hosted PostgreSQL |
| Date without time | Due time defaults to 11:59 PM in the app timezone |
| Time display | 12-hour format with AM/PM everywhere (UI and agent replies) |
| Timezone | One app timezone, Asia/Kolkata by default |
| Duplicate create | Creating the same title and due date within about 60 seconds returns the existing task |
| Priority values | LOW, MEDIUM, HIGH only |
| Delete | Always needs an explicit user confirmation; enforced by the backend |
| AI optional | Manual task management works with AI disabled, the key missing or the provider down |
| Users | Single user; all data still carries a user id so auth can be added later |
| Provider and model | Configurable by environment; default chosen in the model-integration phase |

## 8. Success metrics

- **Safety:** zero deletions without a user confirmation, proven by tests and evals.
- **Isolation:** zero cross-user or cross-conversation reads in isolation tests.
- **Honesty:** zero cases in the evals where a failed tool call is reported as success.
- **Agent quality:** pass rate on 30 to 50 eval cases; the target number is set after the first baseline run.
- **Reliability:** provider failure never crashes the server and the user can retry.
- **Manual mode:** every task function works with no AI configured.
- **Performance:** CRUD calls stay fast against the hosted database; the target is re-measured because of network latency.
- **Cost:** step, history and output limits are enforced and token usage is logged on every chat request.

## 9. Constraints and assumptions

- One developer; built phase by phase with approval at each gate.
- Node.js LTS on the developer machine; Supabase project for the database; a test database that is separate from development data.
- An API key for one supported model provider, needed from the model-integration phase onward; internet access for agent mode.
- The chosen model supports tool calling.
- Secrets only in environment variables, never in the client or in logs.

## 10. Release plan

| Release step | Phase | Outcome |
| --- | --- | --- |
| Foundation | 0 | App runs, database connected, tests run |
| Manual app | 1 | Full TODO app without AI |
| Optional extras | 1B | Only chosen extensions |
| Model | 2 | Streaming chat, no tools |
| Agent | 3 | Seven tools, agent loop, terminal trace |
| Chat UI | 4 | Natural-language CRUD in the interface |
| Memory | 5 | Persistent, isolated conversations |
| Safety | 6 | Confirmation, trace, evals, limits |
| Voice | 7 | Speech input and optional speak-back |
| Auth and deploy | 8 | Planned separately, after v1 |

## 11. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Prompt injection through task text | Harmful actions | Data-not-instructions rule, no direct delete tool, confirmation in code, injection tests |
| Model reports false success | User loses trust | Result envelope with ok flag, prompt rule, honesty evals |
| Duplicate tasks on retry or double-send | Messy data | Service-level dedupe within about 60 seconds |
| Stream cut after a database write | History misses what happened | Persist the assistant message even when the stream is aborted |
| History window cuts a tool call from its result | Provider error | Trim history in whole message groups |
| Large bulk requests hit the step limit | Incomplete work | Parallel tool calls, clear step-limit message, possible bulk tool later |
| Cost growth | Unexpected bills | Limits, cheap development model, token logging |
| Hosted database latency | Slower responses | Pooled connection, re-measured targets |
| Unauthenticated chat endpoint | Misuse and cost once public | Local only in v1; rate limiting and auth before any deployment |

## 12. Decisions log and open questions

| # | Decision or question | Status |
| --- | --- | --- |
| 1 | v1 is web only | Decided |
| 2 | Next.js and TypeScript stack from the existing documents | Decided |
| 3 | Date-only tasks are due at 11:59 PM; times shown in 12-hour format | Decided |
| 4 | Light duplicate protection in task creation | Decided |
| 5 | Supabase hosted PostgreSQL as the database | Decided |
| 6 | Default model provider and model | Open: choose in the model-integration phase |
| 7 | Eval pass-rate target | Open: set after the first baseline run |
| 8 | Test database: local PostgreSQL or a second Supabase project | Open |
| 9 | Summarizing old messages in long conversations | Open: optional, later |
