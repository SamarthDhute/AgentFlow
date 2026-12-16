import { simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { createAgentUIMessageResponse, runChatAgent } from "@/agent/run-agent";
import type { ConversationRow, MessageRow, TaskRow } from "@/db/schema";
import { parseEnv } from "@/lib/env";
import type {
  AppendMessageRecord,
  ConversationRepository,
} from "@/repositories/conversation.repository";
import type {
  CreateTaskRecord,
  ListTasksRepoFilter,
  TaskRepository,
  UpdateTaskRecord,
} from "@/repositories/task.repository";
import { createConversationService, toUIMessages } from "@/services/conversation.service";
import { createTaskService } from "@/services/task.service";

const USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

function createTestRepos() {
  const taskRows: TaskRow[] = [];
  const convRows: ConversationRow[] = [];
  const msgRows: MessageRow[] = [];

  const taskRepo: TaskRepository = {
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
      taskRows.push(row);
      return row;
    },
    async list(userId: string, filter: ListTasksRepoFilter): Promise<TaskRow[]> {
      let res = taskRows.filter((r) => r.userId === userId);
      if (filter.q) res = res.filter((r) => r.title.toLowerCase().includes(filter.q!.toLowerCase()));
      return res;
    },
    async findById(userId: string, id: string): Promise<TaskRow | null> {
      return taskRows.find((r) => r.id === id && r.userId === userId) ?? null;
    },
    async findRecentDuplicate(): Promise<TaskRow | null> {
      return null;
    },
    async update(userId: string, id: string, data: UpdateTaskRecord): Promise<TaskRow | null> {
      const idx = taskRows.findIndex((r) => r.id === id && r.userId === userId);
      if (idx === -1) return null;
      const updated = { ...taskRows[idx]!, ...data };
      taskRows[idx] = updated;
      return updated;
    },
    async delete(): Promise<boolean> {
      return false;
    },
    async markCompleted(): Promise<TaskRow | null> {
      return null;
    },
  };

  const convRepo: ConversationRepository = {
    async create(userId, title = null, now = new Date()) {
      const row: ConversationRow = {
        id: crypto.randomUUID(),
        userId,
        title,
        createdAt: now,
        updatedAt: now,
      };
      convRows.push(row);
      return row;
    },
    async list(userId) {
      return convRows.filter((c) => c.userId === userId);
    },
    async findById(userId, id) {
      return convRows.find((c) => c.id === id && c.userId === userId) ?? null;
    },
    async findWithMessages(userId, id) {
      const conv = convRows.find((c) => c.id === id && c.userId === userId);
      if (!conv) return null;
      return { conversation: conv, messages: msgRows.filter((m) => m.conversationId === id) };
    },
    async rename() {
      return null;
    },
    async delete() {
      return false;
    },
    async appendMessage(record: AppendMessageRecord) {
      const msg: MessageRow = {
        id: crypto.randomUUID(),
        conversationId: record.conversationId,
        role: record.role,
        parts: record.parts,
        createdAt: record.now,
      };
      msgRows.push(msg);
      return msg;
    },
  };

  return {
    taskService: createTaskService(taskRepo),
    convService: createConversationService(convRepo),
    taskRows,
    msgRows,
  };
}

describe("Phase 5 Conversation Memory & Abort Persistence (FR-CONV-004, 005, 009)", () => {
  it("preserves follow-up context across turns in one conversation and isolates another (FR-CONV-004, FR-CONV-005)", async () => {
    const { taskService, convService } = createTestRepos();
    const convA = await convService.create("user-1", { title: "Chat A" });
    const convB = await convService.create("user-1", { title: "Chat B" });

    // Turn 1 in Chat A: "add task call mom"
    await convService.appendMessage("user-1", convA.id, "user", [
      { type: "text", text: "add task call mom" },
    ]);

    const modelTurn1 = new MockLanguageModelV4({
      doStream: [
        {
          stream: simulateReadableStream({
            chunks: [
              {
                type: "tool-call",
                toolCallId: "call-mom-1",
                toolName: "createTask",
                input: JSON.stringify({ title: "call mom", priority: "MEDIUM" }),
              },
              {
                type: "finish",
                finishReason: { unified: "tool-calls", raw: undefined },
                logprobs: undefined,
                usage: USAGE,
              },
            ],
          }),
        },
        {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "t1" },
              { type: "text-delta", id: "t1", delta: 'Added "call mom".' },
              { type: "text-end", id: "t1" },
              {
                type: "finish",
                finishReason: { unified: "stop", raw: undefined },
                logprobs: undefined,
                usage: USAGE,
              },
            ],
          }),
        },
      ],
    });

    const hist1 = toUIMessages((await convService.getWithMessages("user-1", convA.id)).messages);
    const run1 = await runChatAgent({
      userId: "user-1",
      conversationId: convA.id,
      messages: hist1,
      modelOverride: modelTurn1,
      serviceOverride: taskService,
      envOverride: parseEnv({}),
    });

    const resp1 = createAgentUIMessageResponse(run1.result, run1.maxSteps, "r1", {
      conversationId: convA.id,
      originalMessages: hist1,
      onAssistantFinish: async (msg) => {
        await convService.appendMessage("user-1", convA.id, "assistant", msg.parts);
      },
    });
    await resp1.text();

    // Turn 2 in Chat A: "make it high priority"
    await convService.appendMessage("user-1", convA.id, "user", [
      { type: "text", text: "make it high priority" },
    ]);

    const hist2 = toUIMessages((await convService.getWithMessages("user-1", convA.id)).messages);
    const createdTasks = await taskService.list("user-1", { q: "call mom" });
    expect(createdTasks).toHaveLength(1);
    const momTaskId = createdTasks[0]!.id;

    const modelTurn2 = new MockLanguageModelV4({
      doStream: [
        {
          stream: simulateReadableStream({
            chunks: [
              {
                type: "tool-call",
                toolCallId: "call-mom-2",
                toolName: "updateTask",
                input: JSON.stringify({ id: momTaskId, priority: "HIGH" }),
              },
              {
                type: "finish",
                finishReason: { unified: "tool-calls", raw: undefined },
                logprobs: undefined,
                usage: USAGE,
              },
            ],
          }),
        },
        {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "t2" },
              { type: "text-delta", id: "t2", delta: 'Updated "call mom" to HIGH priority.' },
              { type: "text-end", id: "t2" },
              {
                type: "finish",
                finishReason: { unified: "stop", raw: undefined },
                logprobs: undefined,
                usage: USAGE,
              },
            ],
          }),
        },
      ],
    });

    const run2 = await runChatAgent({
      userId: "user-1",
      conversationId: convA.id,
      messages: hist2,
      modelOverride: modelTurn2,
      serviceOverride: taskService,
      envOverride: parseEnv({}),
    });
    expect(await run2.result.text).toContain("HIGH priority");
    expect((await taskService.getById("user-1", momTaskId)).priority).toBe("HIGH");

    // Verify Turn 2 received Turn 1's user message in its prompt
    const turn2UserTexts = JSON.stringify(modelTurn2.doStreamCalls[0]?.prompt ?? []);
    expect(turn2UserTexts).toContain("add task call mom");

    // Verify Chat B has zero knowledge of Chat A
    await convService.appendMessage("user-1", convB.id, "user", [
      { type: "text", text: "hello in chat B" },
    ]);
    const histB = toUIMessages((await convService.getWithMessages("user-1", convB.id)).messages);
    const modelB = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: "text-start", id: "tb" },
            { type: "text-delta", id: "tb", delta: "Hi!" },
            { type: "text-end", id: "tb" },
            {
              type: "finish",
              finishReason: { unified: "stop", raw: undefined },
              logprobs: undefined,
              usage: USAGE,
            },
          ],
        }),
      }),
    });
    const runB = await runChatAgent({
      userId: "user-1",
      conversationId: convB.id,
      messages: histB,
      modelOverride: modelB,
      serviceOverride: taskService,
      envOverride: parseEnv({}),
    });
    await runB.result.text;
    expect(JSON.stringify(modelB.doStreamCalls[0]?.prompt ?? [])).not.toContain("call mom");
  });

  it("saves the assistant message with tool call parts when aborted after createTask (FR-CONV-009)", async () => {
    const { taskService, convService, taskRows, msgRows } = createTestRepos();
    const conv = await convService.create("user-1");
    await convService.appendMessage("user-1", conv.id, "user", [
      { type: "text", text: "add task buy tea" },
    ]);

    const abortController = new AbortController();
    let savedAssistantMsg: UIMessage | null = null;

    const model = new MockLanguageModelV4({
      doStream: [
        {
          stream: simulateReadableStream({
            chunks: [
              {
                type: "tool-call",
                toolCallId: "call-tea",
                toolName: "createTask",
                input: JSON.stringify({ title: "buy tea", priority: "MEDIUM" }),
              },
              {
                type: "finish",
                finishReason: { unified: "tool-calls", raw: undefined },
                logprobs: undefined,
                usage: USAGE,
              },
            ],
          }),
        },
        {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start", id: "t-abort" },
              { type: "text-delta", id: "t-abort", delta: "Created " },
            ],
          }),
        },
      ],
    });

    const hist = toUIMessages((await convService.getWithMessages("user-1", conv.id)).messages);
    const { result, maxSteps } = await runChatAgent({
      userId: "user-1",
      conversationId: conv.id,
      messages: hist,
      modelOverride: model,
      serviceOverride: taskService,
      abortSignal: abortController.signal,
      envOverride: parseEnv({}),
      onStepFinish: (step) => {
        if (step.toolResults.length > 0) {
          // Simulate user pressing Stop right after createTask completes
          abortController.abort();
        }
      },
    });

    const response = createAgentUIMessageResponse(result, maxSteps, "req-abort", {
      conversationId: conv.id,
      originalMessages: hist,
      onAssistantFinish: async (msg) => {
        savedAssistantMsg = msg;
        await convService.appendMessage("user-1", conv.id, "assistant", msg.parts);
      },
    });

    await response.text();

    expect(taskRows).toHaveLength(1);
    expect(taskRows[0]?.title).toBe("buy tea");
    expect(savedAssistantMsg).not.toBeNull();
    expect(msgRows).toHaveLength(2); // user + saved assistant message
    const assistantPartsJson = JSON.stringify(msgRows[1]?.parts ?? []);
    expect(assistantPartsJson).toContain("tool-createTask");
  });
});
