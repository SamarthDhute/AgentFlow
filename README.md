# AgentFlow

Chat-first personal TODO and productivity web application built to demonstrate AI agent engineering end-to-end (Next.js App Router + Vercel AI SDK + Drizzle ORM + PostgreSQL).

See [docs/PRD.md](./docs/PRD.md), [docs/SRS.md](./docs/SRS.md), [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md), [docs/PHASES.md](./docs/PHASES.md), [docs/EVALS.md](./docs/EVALS.md), and [docs/SECURITY.md](./docs/SECURITY.md).

## Prerequisites

- **Node.js** (LTS; verified on `v24.19.0`) and **npm** (`11.17.0`)
- **Supabase** project for development PostgreSQL (`DATABASE_URL` pooled + `DATABASE_URL_MIGRATE` direct)
- **Test database (`DATABASE_URL_TEST`)** — second Supabase project (Decision **D-8**)

## Setup

1. Install dependencies:

```bash
npm install
```

2. Create `.env.local` from `.env.example` and fill in your connection strings:

- `DATABASE_URL`: Dev Supabase **Transaction/Session pooler** connection string (used by the running app)
- `DATABASE_URL_MIGRATE`: Dev Supabase **Direct** connection string (used only by `drizzle-kit`)
- `DATABASE_URL_TEST`: Second Supabase project connection string for `npm run test:integration` (never point this to your development DB)
- `APP_TIMEZONE`: IANA timezone (default `Asia/Kolkata`)
- `LOG_LEVEL`: `debug` | `info` | `warn` | `error` (default `info`)
- `AI_PROVIDER` / `AI_MODEL`: Decision **D-4** default `google` / `gemini-3.5-flash-lite`
- `GOOGLE_GENERATIVE_AI_API_KEY` (or `GEMINI_API_KEY`): Gemini API key for chat and `npm run test:live`
- `MAX_AGENT_STEPS`, `MAX_HISTORY_MESSAGES`, `MAX_OUTPUT_TOKENS`: Agent limits (defaults `8`, `30`, `1024`)

3. Apply database migrations:

```bash
npm run db:migrate
```

4. Start the development server:

```bash
npm run dev
```

Visit `http://localhost:3000` and check `http://localhost:3000/api/health`.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Start Next.js dev server |
| `npm run build` | Build production bundle |
| `npm run lint` | Run ESLint (including layer import boundary checks) |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run test` | Run offline unit and mocked-agent tests (no network/DB) |
| `npm run test:integration` | Run integration tests against `DATABASE_URL_TEST` |
| `npm run test:live` | Run manual real-model tests (Phase 2+) |
| `npm run db:generate` | Generate Drizzle SQL migrations |
| `npm run db:migrate` | Apply Drizzle migrations using `DATABASE_URL_MIGRATE` |
| `npm run db:migrate:test` | Apply Drizzle migrations to `DATABASE_URL_TEST` |
| `npm run db:studio` | Open Drizzle Studio |
| `npm run agent:cli` | Run agent from terminal with step trace (Phase 3+) |
| `npx tsx tests/evals/run-evals.ts` | Run the 32-case live eval suite (see `docs/EVALS.md`) |

## Installed Dependency Versions

| Package | Version |
|---|---|
| `next` | `16.5.1` |
| `react` / `react-dom` | `19.3.1` |
| `typescript` | `6.0.3` |
| `tailwindcss` / `@tailwindcss/postcss` | `4.3.5` |
| `zod` | `4.6.7` |
| `ai` | `7.1.5` |
| `@ai-sdk/react` | `4.0.201` |
| `@ai-sdk/google` | `4.0.139` |
| `drizzle-orm` | `0.45.4` |
| `drizzle-kit` | `0.31.11` |
| `pg` | `8.23.1` |
| `swr` | `2.5.1` |
| `vitest` / `@vitest/coverage-v8` | `5.1.2` |
| `@testing-library/react` / `jsdom` | `16.3.3` / `31.3.0` |
| `eslint` / `eslint-config-next` | `9.39.5` / `16.5.1` |
| `prettier` / `eslint-config-prettier` | `3.10.3` / `10.2.0` |
| `dotenv` | `18.0.10` |
| `tsx` | `4.23.16` |

## Voice Input & Hinglish Manual Testing Notes (`FR-VOICE-001`–`004`)

- **Auto language detection (default `Auto`):** Records mic audio with `MediaRecorder` when AI is available and sends it to `POST /api/voice/transcribe` (`Gemini`), which auto-detects spoken `en-IN`, `hi-IN`, or `hinglish`, shows a `Detected:` badge, and matches `Speak replies` to the detected/reply language.
- **Browser fallback:** If AI is unconfigured or `MediaRecorder` is unavailable, `Auto` falls back seamlessly to browser `SpeechRecognition` (`en-IN`) + text-based language detection; browsers without speech or audio APIs show a disabled mic button while text input works normally.
- **Manual modes:** Selecting `en-IN` or `hi-IN` uses browser `SpeechRecognition` directly (no extra transcription API call).
- **Recommended workflow:** Keep **Auto-send** off (default) so you can quickly verify transcripts before hitting **Send**. Toggle **Speak replies** to hear assistant responses read aloud via `SpeechSynthesis`.
