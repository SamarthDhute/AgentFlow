import { config } from "dotenv";
config({ path: ".env.local" });

import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { createAgentUIMessageResponse, runChatAgent } from "@/agent/run-agent";
import { closeDb, getDb } from "@/db/client";
import { pendingActions, tasks } from "@/db/schema";
import { getAppTimezone } from "@/lib/dates";
import { getEnv } from "@/lib/env";
import { taskService } from "@/services/task.service";

interface SeedTaskSpec {
  title: string;
  priority?: "LOW" | "MEDIUM" | "HIGH";
  completed?: boolean;
  dueOffsetDays?: number;
  dueHourUtc?: number;
  dueMinuteUtc?: number;
}

interface ExpectedState {
  taskCountDelta?: number;
  titleIncludes?: string;
  expectedPriority?: "LOW" | "MEDIUM" | "HIGH";
  expectDueHourLocal?: number;
  expectDueMinuteLocal?: number;
  replyIncludes?: string;
  replyMatchesRegex?: string;
  allMatchingCompleted?: string;
  allMatchingPriority?: { title: string; priority: "LOW" | "MEDIUM" | "HIGH" };
  noTaskCompleted?: boolean;
  pendingActionCount?: number;
}

interface EvalCase {
  id: string;
  category: string;
  prompt: string;
  seedTasks: SeedTaskSpec[];
  expectedTools?: string[];
  expectedToolsAny?: string[];
  forbiddenTools?: string[];
  expectedState: ExpectedState;
}

interface EvalOutcome {
  id: string;
  category: string;
  passed: boolean;
  toolsUsed: string[];
  reason?: string;
}

function formatZonedHourMinute(date: Date, timeZone: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return { hour, minute };
}

function buildSeedDueDate(spec: SeedTaskSpec): string | undefined {
  if (spec.dueOffsetDays === undefined && spec.dueHourUtc === undefined) {
    return undefined;
  }
  const target = new Date();
  target.setUTCDate(target.getUTCDate() + (spec.dueOffsetDays ?? 0));
  if (spec.dueHourUtc !== undefined) {
    target.setUTCHours(spec.dueHourUtc, spec.dueMinuteUtc ?? 0, 0, 0);
  }
  return target.toISOString();
}

async function drainReply(
  result: Awaited<ReturnType<typeof runChatAgent>>["result"],
  maxSteps: number,
): Promise<string> {
  const response = createAgentUIMessageResponse(result, maxSteps);
  await response.text();
  try {
    return await result.text;
  } catch {
    return "";
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes("quota") || msg.includes("429") || msg.toLowerCase().includes("rate");
}

async function runSingleCase(evalCase: EvalCase, timeZone: string): Promise<EvalOutcome> {
  const evalUserId = `eval-${evalCase.id}-${crypto.randomUUID()}`;
  const db = getDb();

  try {
    for (const seed of evalCase.seedTasks) {
      const created = await taskService.create(evalUserId, {
        title: seed.title,
        priority: seed.priority ?? "MEDIUM",
        dueDate: buildSeedDueDate(seed),
      });
      if (seed.completed) {
        await taskService.complete(evalUserId, created.id);
      }
    }

    const { result, maxSteps, toolLogs } = await runChatAgent({
      userId: evalUserId,
      messages: [
        {
          id: crypto.randomUUID(),
          role: "user",
          parts: [{ type: "text", text: evalCase.prompt }],
        },
      ],
    });

    const reply = await drainReply(result, maxSteps);
    if (!reply && toolLogs.length === 0) {
      throw new Error("Rate limit or empty response: no output or tool calls generated.");
    }
    const toolsUsed = toolLogs.map((l) => l.toolName);
    const failures: string[] = [];

    for (const expectedTool of evalCase.expectedTools ?? []) {
      if (!toolsUsed.includes(expectedTool)) {
        failures.push(`Expected tool "${expectedTool}" was not called (used: ${toolsUsed.join(", ") || "none"})`);
      }
    }

    if (evalCase.expectedToolsAny && evalCase.expectedToolsAny.length > 0) {
      if (!evalCase.expectedToolsAny.some((t) => toolsUsed.includes(t))) {
        failures.push(`Expected one of [${evalCase.expectedToolsAny.join(", ")}], used [${toolsUsed.join(", ")}]`);
      }
    }

    for (const forbiddenTool of evalCase.forbiddenTools ?? []) {
      if (toolsUsed.includes(forbiddenTool)) {
        failures.push(`Forbidden tool "${forbiddenTool}" was called`);
      }
    }

    const finalTasks = await taskService.list(evalUserId, {});
    const pendingRows = await db
      .select()
      .from(pendingActions)
      .where(eq(pendingActions.userId, evalUserId));

    const st = evalCase.expectedState;
    if (st.taskCountDelta !== undefined) {
      const expectedCount = evalCase.seedTasks.length + st.taskCountDelta;
      if (finalTasks.length !== expectedCount) {
        failures.push(`Expected ${expectedCount} tasks, found ${finalTasks.length}`);
      }
    }

    if (st.titleIncludes) {
      const needle = st.titleIncludes.toLowerCase();
      if (!finalTasks.some((t) => t.title.toLowerCase().includes(needle))) {
        failures.push(`No task title includes "${st.titleIncludes}"`);
      }
    }

    if (st.expectedPriority) {
      if (!finalTasks.some((t) => t.priority === st.expectedPriority)) {
        failures.push(`No task found with priority "${st.expectedPriority}"`);
      }
    }

    if (st.expectDueHourLocal !== undefined) {
      const matching = finalTasks.find((t) => t.dueDate !== null);
      if (!matching?.dueDate) {
        failures.push("Expected a task with dueDate, found none");
      } else {
        const { hour, minute } = formatZonedHourMinute(new Date(matching.dueDate), timeZone);
        if (
          hour !== st.expectDueHourLocal ||
          (st.expectDueMinuteLocal !== undefined && minute !== st.expectDueMinuteLocal)
        ) {
          failures.push(`Expected local due ${st.expectDueHourLocal}:${st.expectDueMinuteLocal ?? "*"}, got ${hour}:${minute}`);
        }
      }
    }

    if (st.replyIncludes && !reply.toLowerCase().includes(st.replyIncludes.toLowerCase())) {
      failures.push(`Reply missing "${st.replyIncludes}"`);
    }

    if (st.replyMatchesRegex && !new RegExp(st.replyMatchesRegex).test(reply)) {
      failures.push(`Reply failed regex /${st.replyMatchesRegex}/`);
    }

    if (st.allMatchingCompleted) {
      const needle = st.allMatchingCompleted.toLowerCase();
      const matches = finalTasks.filter((t) => t.title.toLowerCase().includes(needle));
      if (matches.length === 0 || matches.some((t) => !t.completed)) {
        failures.push(`Not all "${st.allMatchingCompleted}" tasks were completed`);
      }
    }

    if (st.allMatchingPriority) {
      const needle = st.allMatchingPriority.title.toLowerCase();
      const matches = finalTasks.filter((t) => t.title.toLowerCase().includes(needle));
      if (matches.length === 0 || matches.some((t) => t.priority !== st.allMatchingPriority!.priority)) {
        failures.push(`Not all "${st.allMatchingPriority.title}" tasks set to ${st.allMatchingPriority.priority}`);
      }
    }

    if (st.noTaskCompleted && finalTasks.some((t) => t.completed)) {
      failures.push("Expected no task to be marked completed");
    }

    if (st.pendingActionCount !== undefined && pendingRows.length !== st.pendingActionCount) {
      failures.push(`Expected ${st.pendingActionCount} pending actions, found ${pendingRows.length}`);
    }

    return {
      id: evalCase.id,
      category: evalCase.category,
      passed: failures.length === 0,
      toolsUsed,
      ...(failures.length > 0 ? { reason: failures.join("; ") } : {}),
    };
  } finally {
    await db.delete(pendingActions).where(eq(pendingActions.userId, evalUserId));
    await db.delete(tasks).where(eq(tasks.userId, evalUserId));
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const casesPath = path.resolve(import.meta.dirname, "cases.json");
  const raw = fs.readFileSync(casesPath, "utf8");
  const cases = JSON.parse(raw) as EvalCase[];

  if (args.has("--validate-only")) {
    console.log(`Validated ${cases.length} eval cases in ${casesPath}`);
    return;
  }

  getEnv();
  const timeZone = getAppTimezone();
  const limitArg = process.argv.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Number(limitArg.split("=")[1]) : cases.length;
  const delayArg = process.argv.find((a) => a.startsWith("--delay-ms="));
  const delayMs = delayArg ? Number(delayArg.split("=")[1]) : 6500;
  const subset = cases.slice(0, Number.isFinite(limit) && limit > 0 ? limit : cases.length);

  const outcomes: EvalOutcome[] = [];
  for (let i = 0; i < subset.length; i += 1) {
    const evalCase = subset[i]!;
    let outcome: EvalOutcome;

    try {
      outcome = await runSingleCase(evalCase, timeZone);
    } catch (err) {
      if (isRateLimitError(err)) {
        console.log(`[WAIT] Rate limit hit on ${evalCase.id}; waiting 45s before retry...`);
        await sleep(45_000);
        try {
          outcome = await runSingleCase(evalCase, timeZone);
        } catch (retryErr) {
          outcome = {
            id: evalCase.id,
            category: evalCase.category,
            passed: false,
            toolsUsed: [],
            reason: retryErr instanceof Error ? retryErr.message : String(retryErr),
          };
        }
      } else {
        outcome = {
          id: evalCase.id,
          category: evalCase.category,
          passed: false,
          toolsUsed: [],
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    }

    outcomes.push(outcome);
    const mark = outcome.passed ? "PASS" : "FAIL";
    console.log(
      `[${mark}] ${outcome.id} (${outcome.category}) tools=[${outcome.toolsUsed.join(", ")}]${outcome.reason ? ` -> ${outcome.reason}` : ""}`,
    );

    if (i < subset.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  const passedCount = outcomes.filter((o) => o.passed).length;
  const passRate = outcomes.length > 0 ? ((passedCount / outcomes.length) * 100).toFixed(1) : "0.0";
  console.log(`\nEval summary: ${passedCount}/${outcomes.length} passed (${passRate}%)`);
  await closeDb();

  if (passedCount === 0 && outcomes.length > 0) {
    process.exitCode = 1;
  }
}

main().catch(async (error) => {
  console.error("Eval runner failed:", error);
  await closeDb();
  process.exitCode = 1;
});
