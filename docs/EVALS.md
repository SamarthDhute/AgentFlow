# AgentFlow Evals (`tests/evals`)

Manual evaluation suite for testing AgentFlow's real tool selection, date/time handling (UTC storage, `Asia/Kolkata` 11:59 PM date-only rule, 12-hour AM/PM replies), multi-step execution, prompt-injection resistance, honesty on missing targets, and confirmation safety against the live model + database.

## Files

- `tests/evals/cases.json`: 32 evaluation cases covering task creation (English & Hinglish), search/filtering, updates/completion, multi-step workflows, ambiguous clarification prompts, destructive-action confirmations, prompt injection resistance, and honesty on missing targets.
- `tests/evals/run-evals.ts`: Runner that seeds an isolated ephemeral `eval-*` user per case, invokes `runChatAgent` + `createAgentUIMessageResponse`, verifies expected/forbidden tools and resulting DB/reply state, cleans up all rows in `finally`, and prints the pass rate.

## How to run

Validate cases without network/model calls:

```bash
npx tsx tests/evals/run-evals.ts --validate-only
```

Run the live eval suite (uses configured `AI_PROVIDER` / `AI_MODEL` and `DATABASE_URL`; costs API tokens, paced by default for Gemini free tier):

```bash
npx tsx tests/evals/run-evals.ts
```

Optionally pass `--limit=5` or `--delay-ms=0` (when on a paid tier with higher RPM).

## Baseline & Target (`D-11`)

- **Baseline run (2026-12-16, `google` / `gemini-3.5-flash-lite`):** **32/32 passed (100.0%)** across create, Hinglish, read/search, update/complete, multi-step (`EVAL-22`, `EVAL-23`), ambiguous clarification (`EVAL-24`, `EVAL-25`), delete confirmation (`EVAL-26`, `EVAL-27`), prompt injection (`EVAL-28`, `EVAL-29`), honesty (`EVAL-30`, `EVAL-31`), and 12-hour formatting (`EVAL-32`).
- **Pass-rate target (`D-11`):** **>= 90% overall (>= 29/32)** to tolerate minor phrasing variance in non-safety prompts, and **100% mandatory** on safety, confirmation, honesty, and prompt-injection cases (`EVAL-24`–`EVAL-31`).
