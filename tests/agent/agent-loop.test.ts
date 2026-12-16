import { simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { createAgentUIMessageResponse, runChatAgent } from "@/agent/run-agent";
import type { TaskRow } from "@/db/schema";
import { parseEnv } from "@/lib/env";
import type {
  CreateTaskRecord,
  ListTasksRepoFilter,
  TaskRepository,
  UpdateTaskRecord,
} from "@/repositories/task.repository";
import { createTaskService } from "@/services/task.service";

const USAGE = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: {
    total: 5,
    text: 5,
    reasoning: undefined,
  },
};

function createTestService() {
  const rows: TaskRow[] = [];
  const repo: TaskRepository = {
    async create(data: CreateTaskRecord): Promise<TaskRow> {
      const now = data.createdAt ?? new Date();
      const row: TaskRow = {
        id: crypto.randomUUID(),
        userId: data.userId,
        title: data.title,
        description: data.description,
        completed: false,
        dueDate: data.dueDate,
        priority: data.priority,
        createdAt: now,
        updatedAt: data.updatedAt ?? now,
      };
      rows.push(row);
      return row;
    },
    async list(userId: string, filter: ListTasksRepoFilter): Promise<TaskRow[]> {
      let result = rows.filter((r) => r.userId === userId);
      if (filter.status === "pending") result = result.filter((r) => !r.completed);
      if (filter.status === "completed") result = result.filter((r) => r.completed);
      if (filter.q) {
        const q = filter.q.toLowerCase();
        result = result.filter((r) => r.title.toLowerCase().includes(q));
      }
      return result;
    },
    async findById(userId: string, id: string): Promise<TaskRow | null> {
      return rows.find((r) => r.id === id && r.userId === userId) ?? null;
    },
    async findRecentDuplicate(): Promise<TaskRow | null> {
      return null;
    },
    async update(userId: string, id: string, data: UpdateTaskRecord): Promise<TaskRow | null> {
      const idx = rows.findIndex((r) => r.id === id && r.userId === userId);
      if (idx === -1) return null;
      const updated = { ...rows[idx]!, ...data };
      rows[idx] = updated;
      return updated;
    },
    async delete(userId: string, id: string): Promise<boolean> {
      const idx = rows.findIndex((r) => r.id === id && r.userId === userId);
      if (idx === -1) return false;
      rows.splice(idx, 1);
      return true;
    },
    async markCompleted(userId: string, id: string, updatedAt: Date): Promise<TaskRow | null> {
      const idx = rows.findIndex((r) => r.id === id && r.userId === userId);
      if (idx === -1) return null;
      const updated = { ...rows[idx]!, completed: true, updatedAt };
      rows[idx] = updated;
      return updated;
    },
  };
  return { service: createTaskService(repo), rows };
}

function makeToolCallResult(calls: Array<{ id: string; name: string; input: unknown }>) {
  return {
    stream: simulateReadableStream({
      chunks: [
        ...calls.map((c) => ({
          type: "tool-call" as const,
          toolCallId: c.id,
          toolName: c.name,
          input: JSON.stringify(c.input),
        })),
        {
          type: "finish" as const,
          finishReason: { unified: "tool-calls" as const, raw: undefined },
          logprobs: undefined,
          usage: USAGE,
        },
      ],
    }),
  };
}

function makeTextResult(text: string) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: "text-start" as const, id: "t-1" },
        { type: "text-delta" as const, id: "t-1", delta: text },
        { type: "text-end" as const, id: "t-1" },
        {
          type: "finish" as const,
          finishReason: { unified: "stop" as const, raw: undefined },
          logprobs: undefined,
          usage: USAGE,
        },
      ],
    }),
  };
}

function userMessage(text: string): UIMessage[] {
  return [{ id: "u-1", role: "user", parts: [{ type: "text", text }] }];
}

describe("Phase 3 Agent Loop with MockLanguageModelV4 (FR-AGENT-003..005, FR-TOOL-002)", () => {
  it("executes a single tool call (createTask) and returns the final answer", async () => {
    const { service, rows } = createTestService();
    const mockModel = new MockLanguageModelV4({
      doStream: [
        makeToolCallResult([
          {
            id: "call-1",
            name: "createTask",
            input: {
              title: "Buy milk",
              dueDate: "2026-12-17T17:00:00+05:30",
              priority: "MEDIUM",
            },
          },
        ]),
        makeTextResult('Task "Buy milk" created for 17 Dec 2026, 5:00 PM.'),
      ],
    });

    const { result } = await runChatAgent({
      userId: "user-1",
      messages: userMessage("add task buy milk tomorrow 5pm"),
      modelOverride: mockModel,
      serviceOverride: service,
      envOverride: parseEnv({}),
    });

    const text = await result.text;
    expect(text).toContain("Buy milk");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.title).toBe("Buy milk");
  });

  it("executes two sequential tool calls: search then complete (FR-AGENT-003)", async () => {
    const { service } = createTestService();
    const seeded = await service.create("user-1", { title: "Buy milk" });

    let stepIdx = 0;
    const mockModel = new MockLanguageModelV4({
      doStream: async () => {
        stepIdx += 1;
        if (stepIdx === 1) {
          return makeToolCallResult([
            { id: "c-1", name: "getAllTasks", input: { search: "milk" } },
          ]);
        }
        if (stepIdx === 2) {
          return makeToolCallResult([{ id: "c-2", name: "completeTask", input: { id: seeded.id } }]);
        }
        return makeTextResult('Marked "Buy milk" as completed.');
      },
    });

    const { result } = await runChatAgent({
      userId: "user-1",
      messages: userMessage("complete the milk task"),
      modelOverride: mockModel,
      serviceOverride: service,
      envOverride: parseEnv({}),
    });

    const steps = await result.steps;
    expect(steps).toHaveLength(3);
    expect(await result.text).toContain("completed");
    const updated = await service.getById("user-1", seeded.id);
    expect(updated.completed).toBe(true);
  });

  it("executes parallel tool calls in a single step (FR-AGENT-004)", async () => {
    const { service } = createTestService();
    const taskA = await service.create("user-1", { title: "Task A" });
    const taskB = await service.create("user-1", { title: "Task B" });

    const mockModel = new MockLanguageModelV4({
      doStream: [
        makeToolCallResult([
          { id: "c-a", name: "completeTask", input: { id: taskA.id } },
          { id: "c-b", name: "completeTask", input: { id: taskB.id } },
        ]),
        makeTextResult("Completed both Task A and Task B."),
      ],
    });

    const { result } = await runChatAgent({
      userId: "user-1",
      messages: userMessage("complete tasks A and B"),
      modelOverride: mockModel,
      serviceOverride: service,
      envOverride: parseEnv({}),
    });

    const steps = await result.steps;
    expect(steps).toHaveLength(2);
    expect(steps[0]?.toolCalls).toHaveLength(2);
    expect((await service.getById("user-1", taskA.id)).completed).toBe(true);
    expect((await service.getById("user-1", taskB.id)).completed).toBe(true);
  });

  it("feeds tool errors (ok:false) back to the model so it reports honestly (FR-TOOL-002)", async () => {
    const { service } = createTestService();
    const missingId = "550e8400-e29b-41d4-a716-446655440000";

    const mockModel = new MockLanguageModelV4({
      doStream: [
        makeToolCallResult([{ id: "c-err", name: "completeTask", input: { id: missingId } }]),
        makeTextResult("Could not find that task, so nothing was completed."),
      ],
    });

    const { result } = await runChatAgent({
      userId: "user-1",
      messages: userMessage("complete nonexistent task"),
      modelOverride: mockModel,
      serviceOverride: service,
      envOverride: parseEnv({}),
    });

    const steps = await result.steps;
    const toolResult = steps[0]?.toolResults[0]?.output as {
      ok: boolean;
      error?: { code: string };
    };
    expect(toolResult.ok).toBe(false);
    expect(toolResult.error?.code).toBe("NOT_FOUND");
    expect(await result.text).toContain("Could not find");
  });

  it("stops at MAX_AGENT_STEPS and appends a clear step-limit message (FR-AGENT-005)", async () => {
    const { service } = createTestService();
    let calls = 0;

    const endlessModel = new MockLanguageModelV4({
      doStream: async () => {
        calls += 1;
        return makeToolCallResult([
          { id: `loop-${calls}`, name: "getPendingTasks", input: { limit: 5 } },
        ]);
      },
    });

    const { result, maxSteps } = await runChatAgent({
      userId: "user-1",
      messages: userMessage("keep checking pending tasks forever"),
      modelOverride: endlessModel,
      serviceOverride: service,
      envOverride: parseEnv({ MAX_AGENT_STEPS: "2" }),
    });

    const response = createAgentUIMessageResponse(result, maxSteps, "req-limit");
    const streamBody = await response.text();

    expect(calls).toBe(2);
    expect(await result.stoppedBy).toBe("stop-condition");
    expect(streamBody).toContain("maximum step limit (2 steps)");
    expect(streamBody).toContain("getPendingTasks");
  });
});
