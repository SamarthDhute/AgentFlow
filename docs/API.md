# AgentFlow REST API Reference

Base URL: `http://localhost:3000`

All responses include an `x-request-id` header.  
All error responses follow the standard shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR | NOT_FOUND | CONFLICT | RATE_LIMITED | MODEL_UNAVAILABLE | INTERNAL",
    "message": "Human-readable message",
    "details": []
  }
}
```

---

## Health

### `GET /api/health`
Checks application and PostgreSQL connectivity.

- **200 OK**: `{ "status": "ok", "database": "connected", "timestamp": "..." }`
- **503 Service Unavailable**: `{ "status": "degraded", "database": "disconnected", "timestamp": "..." }`

---

## Tasks

### Task Object
```json
{
  "id": "uuid",
  "userId": "v1-default-user",
  "title": "Buy milk",
  "description": null,
  "completed": false,
  "dueDate": "2026-12-18T18:29:00.000Z",
  "dueDateFormatted": "18 Dec 2026, 11:59 PM",
  "overdue": false,
  "priority": "MEDIUM",
  "createdAt": "2026-12-15T13:00:00.000Z",
  "updatedAt": "2026-12-15T13:00:00.000Z"
}
```

### `GET /api/tasks`
Lists tasks owned by the current user (`FR-TASK-002`, `FR-TASK-007`, `FR-TASK-010`).

**Query parameters (all optional):**
- `status`: `all` (default) | `pending` | `completed`
- `priority`: `LOW` | `MEDIUM` | `HIGH`
- `dueBefore`: ISO 8601 date (`YYYY-MM-DD`) or date-time
- `dueAfter`: ISO 8601 date (`YYYY-MM-DD`) or date-time
- `q`: Search text matched case-insensitively against `title` and `description`
- `sortBy`: `createdAt` (default) | `dueDate` | `priority`
- `sortOrder`: `desc` (default) | `asc`
- `limit`: integer `1..500`

**Response:** `200 OK`
```json
{
  "tasks": []
}
```

### `POST /api/tasks`
Creates a task (`FR-TASK-001`). Date-only `dueDate` defaults to `11:59 PM` in `APP_TIMEZONE` (`FR-TASK-012`). Creating a task with the same trimmed `title` and `dueDate` within 60 seconds returns the existing task (`FR-TASK-011`).

**Body:**
```json
{
  "title": "Buy milk",
  "description": "Optional notes (max 2000 chars)",
  "dueDate": "2026-12-18",
  "priority": "MEDIUM"
}
```
- **201 Created**: returns the created (or deduplicated) Task object.
- **400 Bad Request**: `VALIDATION_ERROR` with field-level `details`.

### `GET /api/tasks/:id`
Fetches a single task by UUID (`FR-TASK-003`).
- **200 OK**: Task object.
- **400 Bad Request**: invalid UUID (`VALIDATION_ERROR`).
- **404 Not Found**: missing or owned by another user (`NOT_FOUND`).

### `PATCH /api/tasks/:id`
Partially updates a task (`FR-TASK-004`). Pass `"dueDate": null` to clear the due date.
- **Body:** any non-empty subset of `{ title, description, dueDate, priority, completed }`.
- **200 OK**: updated Task object.
- **400 Bad Request**: empty body or invalid field (`VALIDATION_ERROR`).
- **404 Not Found**: missing or owned by another user (`NOT_FOUND`).

### `DELETE /api/tasks/:id`
Deletes a task (`FR-TASK-005`).
- **204 No Content**: empty body.
- **404 Not Found**: missing or owned by another user (`NOT_FOUND`).

### `POST /api/tasks/:id/complete`
Marks a task as completed. Idempotent: repeating on an already-completed task succeeds (`FR-TASK-006`).
- **200 OK**: updated Task object (`completed: true`).
- **404 Not Found**: missing or owned by another user (`NOT_FOUND`).

---

## Chat

### `GET /api/chat`
Returns whether the server AI provider is configured (`FR-UI-009`). Never exposes API keys.
- **200 OK**: `{ "available": true, "provider": "google", "modelId": "gemini-3.5-flash-lite" }` or `{ "available": false }`.

### `POST /api/chat`
Persists the user message, loads trimmed conversation history from PostgreSQL, streams an assistant response using the Vercel AI SDK UI message stream (`FR-AGENT-001`, `FR-CONV-003`, `FR-CONV-008`), and persists the assistant message even on stream abort (`FR-CONV-009`).

**Body:**
```json
{
  "conversationId": "optional-uuid",
  "message": {
    "id": "msg-1",
    "role": "user",
    "parts": [{ "type": "text", "text": "Hello" }]
  }
}
```
*(Also accepts `"messages": [...]` for backwards compatibility.)*

- **200 OK**: UI message stream (`text/event-stream`), includes `x-conversation-id` response header.
- **400 Bad Request**: `VALIDATION_ERROR` on invalid request body.
- **404 Not Found**: `NOT_FOUND` if `conversationId` is missing or belongs to another user.
- **503 Service Unavailable**: `MODEL_UNAVAILABLE` with a friendly message if AI is not configured or provider fails (`FR-AGENT-011`, `FR-AGENT-013`).

---

## Conversations

### `GET /api/conversations`
Lists conversations owned by the current user, ordered newest activity first (`FR-CONV-002`).
- **200 OK**: `{ "conversations": [...] }`.

### `POST /api/conversations`
Creates a new conversation (`FR-CONV-001`). Body optional: `{ "title": "optional" }`.
- **201 Created**: Conversation object.

### `GET /api/conversations/:id`
Loads one conversation and all persisted messages (`FR-CONV-002`, `FR-CONV-003`).
- **200 OK**: `{ "conversation": { ... }, "messages": [...] }`.
- **404 Not Found**: missing or owned by another user (`FR-CONV-005`).

### `PATCH /api/conversations/:id`
Renames a conversation (`FR-CONV-002`). Body: `{ "title": "New title" }`.
- **200 OK**: updated Conversation object.

### `DELETE /api/conversations/:id`
Deletes a conversation and cascades to its messages (`FR-CONV-007`).
- **204 No Content**: empty body.

### `GET /api/conversations/:id/trace`
Returns the ordered tool-call execution trace (`tool_call_logs`) for one conversation owned by the current user (`FR-TOOL-004`, `FR-CHAT-004`).
- **200 OK**: `{ "trace": [{ "id", "conversationId", "messageId", "stepIndex", "toolName", "arguments", "result", "status", "durationMs", "createdAt" }] }`.
- **404 Not Found**: missing or owned by another user.

---

## Confirmations (`FR-SAFE-001`, `FR-SAFE-002`, `FR-SAFE-008`)

### `POST /api/confirmations/:id/confirm`
Executes a pending destructive action (`DELETE_TASK`), deletes the target task, marks the confirmation `CONFIRMED` (single-use), and records a confirmation note in the linked conversation (`D-10`).
- **200 OK**: `{ "confirmation": { ... }, "deletedTaskId": "..." }`.
- **404 Not Found**: confirmation missing or owned by another user.
- **409 Conflict**: confirmation already `CONFIRMED`, `CANCELLED`, or `EXPIRED` (10-minute TTL).

### `POST /api/confirmations/:id/cancel`
Cancels a pending destructive action without deleting the task, marks it `CANCELLED`, and records a cancellation note in the linked conversation (`D-10`).
- **200 OK**: `{ "confirmation": { ... } }`.
- **404 Not Found**: confirmation missing or owned by another user.
- **409 Conflict**: confirmation already resolved or expired.

---

## Voice (`FR-VOICE-001`–`004`)

### `POST /api/voice/transcribe`
Accepts a `multipart/form-data` audio recording (`audio` field, `<= 5 MB`) and uses the configured Gemini multimodal model to transcribe speech while auto-detecting spoken language (`en-IN`, `hi-IN`, or `hinglish`).
- **200 OK**: `{ "transcript": "...", "detectedLanguage": "en-IN" | "hi-IN" | "hinglish", "speechLang": "en-IN" | "hi-IN" }`.
- **400 Bad Request**: `VALIDATION_ERROR` for empty, missing, oversized, or non-audio payloads.
- **503 Service Unavailable**: `MODEL_UNAVAILABLE` when AI is unconfigured or transcription fails.
