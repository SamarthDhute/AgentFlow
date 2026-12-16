import fs from "node:fs";
import path from "node:path";
import { asSchema, type FlexibleSchema } from "ai";
import { describe, expect, it } from "vitest";
import type { AgentContext } from "@/agent/context";
import type { ToolResult } from "@/agent/result";
import { buildTaskTools } from "@/agent/tools";
import type { PendingActionRow, TaskRow } from "@/db/schema";
import type {
  ConfirmationRepository,
  CreatePendingActionRecord,
} from "@/repositories/confirmation.repository";
import type {
  ConversationRepository,
  ConversationWithMessages,
} from "@/repositories/conversation.repository";
import type {
  CreateTaskRecord,
  ListTasksRepoFilter,
  TaskRepository,
  UpdateTaskRecord,
} from "@/repositories/task.repository";
import { createConfirmationService } from "@/services/confirmation.service";
import { createTaskService } from "@/services/task.service";

function createInMemoryService() {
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
      if (filter.priority) result = result.filter((r) => r.priority === filter.priority);
      if (filter.q) {
        const q = filter.q.toLowerCase();
        result = result.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            (r.description?.toLowerCase().includes(q) ?? false),
        );
      }
      if (filter.limit !== undefined) result = result.slice(0, filter.limit);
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
      const current = rows[idx]!;
      const updated: TaskRow = {
        ...current,
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.dueDate !== undefined ? { dueDate: data.dueDate } : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(data.completed !== undefined ? { completed: data.completed } : {}),
        updatedAt: data.updatedAt,
      };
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
      const current = rows[idx]!;
      const updated: TaskRow = { ...current, completed: true, updatedAt };
      rows[idx] = updated;
      return updated;
    },
  };

  const service = createTaskService(repo);
  const pendingRows: PendingActionRow[] = [];
  const confirmationRepo: ConfirmationRepository = {
    async create(record: CreatePendingActionRecord): Promise<PendingActionRow> {
      const row: PendingActionRow = {
        id: crypto.randomUUID(),
        userId: record.userId,
        conversationId: record.conversationId,
        actionType: record.actionType,
        payload: record.payload,
        status: "PENDING",
        createdAt: record.now,
        expiresAt: record.expiresAt,
        resolvedAt: null,
      };
      pendingRows.push(row);
      return row;
    },
    async findById(userId: string, id: string): Promise<PendingActionRow | null> {
      return pendingRows.find((r) => r.id === id && r.userId === userId) ?? null;
    },
    async findActivePendingDelete(
      userId: string,
      taskId: string,
      now: Date,
    ): Promise<PendingActionRow | null> {
      return (
        pendingRows.find(
          (r) =>
            r.userId === userId &&
            r.actionType === "DELETE_TASK" &&
            r.status === "PENDING" &&
            r.expiresAt.getTime() > now.getTime() &&
            r.payload.taskId === taskId,
        ) ?? null
      );
    },
    async markResolvedIfPending(userId, id, status, resolvedAt) {
      const idx = pendingRows.findIndex(
        (r) => r.id === id && r.userId === userId && r.status === "PENDING",
      );
      if (idx === -1) return null;
      const updated: PendingActionRow = { ...pendingRows[idx]!, status, resolvedAt };
      pendingRows[idx] = updated;
      return updated;
    },
  };
  const noopConversationRepo: ConversationRepository = {
    async create() {
      throw new Error("Unused");
    },
    async list() {
      return [];
    },
    async findById() {
      return null;
    },
    async findWithMessages(): Promise<ConversationWithMessages | null> {
      return null;
    },
    async rename() {
      return null;
    },
    async delete() {
      return false;
    },
    async appendMessage() {
      return null;
    },
  };
  const confirmationService = createConfirmationService({
    confirmationRepo,
    taskSvc: service,
    conversationRepo: noopConversationRepo,
  });

  return { service, rows, confirmationService, pendingRows };
}

const dummyCtx: AgentContext = {
  userId: "user-a",
  now: new Date("2026-12-16T08:00:00.000Z"),
  timezone: "Asia/Kolkata",
};

type ToolExecOptions = Parameters<
  NonNullable<ReturnType<typeof buildTaskTools>["createTask"]["execute"]>
>[1];

const execOpts = { toolCallId: "test-call", messages: [] } as unknown as ToolExecOptions;

describe("Phase 3 Task Tools & Invariants (FR-AGENT-002, 007, FR-TOOL-001..005, FR-SAFE-006)", () => {
  it("exposes exactly the 7 required tools with no userId in any inputSchema", async () => {
    const { service } = createInMemoryService();
    const tools = buildTaskTools(dummyCtx, service);

    expect(Object.keys(tools).sort()).toEqual([
      "completeTask",
      "createTask",
      "deleteTask",
      "getAllTasks",
      "getPendingTasks",
      "getTaskById",
      "updateTask",
    ]);

    for (const [name, definition] of Object.entries(tools)) {
      const jsonSchema = await asSchema(definition.inputSchema as FlexibleSchema<unknown>).jsonSchema;
      const properties = (jsonSchema.properties ?? {}) as Record<string, unknown>;
      expect(properties, `Tool ${name} must not expose userId`).not.toHaveProperty("userId");
    }
  });

  it("ensures no tool file imports repositories or db (FR-TOOL-003)", () => {
    const toolsDir = path.resolve(import.meta.dirname, "../../src/agent/tools");
    const files = fs.readdirSync(toolsDir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(8);

    for (const file of files) {
      const content = fs.readFileSync(path.join(toolsDir, file), "utf8");
      expect(content, `${file} must not import repositories`).not.toMatch(/repositories/);
      expect(content, `${file} must not import db`).not.toMatch(/@\/db/);
    }
  });

  it("validates arguments before execution and returns ok:false envelopes on errors (FR-TOOL-001, FR-TOOL-002, FR-SAFE-006)", async () => {
    const { service } = createInMemoryService();
    const tools = buildTaskTools(dummyCtx, service);

    const invalidCreate = (await tools.createTask.execute!(
      { title: "   ", priority: "MEDIUM" },
      execOpts,
    )) as ToolResult<unknown>;
    expect(invalidCreate.ok).toBe(false);
    if (!invalidCreate.ok) {
      expect(invalidCreate.error.code).toBe("VALIDATION_ERROR");
    }

    const missingId = "550e8400-e29b-41d4-a716-446655440000";
    const notFound = (await tools.getTaskById.execute!(
      { id: missingId },
      execOpts,
    )) as ToolResult<unknown>;
    expect(notFound).toEqual({
      ok: false,
      error: {
        code: "NOT_FOUND",
        message: "Task not found.",
      },
    });

    const emptyUpdate = (await tools.updateTask.execute!(
      { id: missingId },
      execOpts,
    )) as ToolResult<unknown>;
    expect(emptyUpdate.ok).toBe(false);
    if (!emptyUpdate.ok) {
      expect(emptyUpdate.error.code).toBe("VALIDATION_ERROR");
    }
  });

  it("executes all 7 tools against TaskService and never deletes in deleteTask", async () => {
    const { service, rows, confirmationService, pendingRows } = createInMemoryService();
    const tools = buildTaskTools(dummyCtx, service, confirmationService);

    const created = (await tools.createTask.execute!(
      { title: "Buy milk", dueDate: "2026-12-17", priority: "HIGH" },
      execOpts,
    )) as ToolResult<{ id: string; title: string; priority: string }>;
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("Expected createTask ok");

    const listed = (await tools.getAllTasks.execute!(
      { search: "milk" },
      execOpts,
    )) as ToolResult<{ tasks: Array<{ id: string }>; count: number }>;
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.data.count).toBe(1);
      expect(listed.data.tasks[0]?.id).toBe(created.data.id);
    }

    const fetched = (await tools.getTaskById.execute!(
      { id: created.data.id },
      execOpts,
    )) as ToolResult<{ id: string }>;
    expect(fetched.ok).toBe(true);

    const updated = (await tools.updateTask.execute!(
      { id: created.data.id, title: "Buy almond milk" },
      execOpts,
    )) as ToolResult<{ title: string }>;
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.data.title).toBe("Buy almond milk");
    }

    const pending = (await tools.getPendingTasks.execute!(
      { limit: 10 },
      execOpts,
    )) as ToolResult<{ count: number }>;
    expect(pending.ok).toBe(true);
    if (pending.ok) {
      expect(pending.data.count).toBe(1);
    }

    // deleteTask must return confirmation_required and leave row intact; calling twice reuses pending action (FR-SAFE-007)
    const delReq = (await tools.deleteTask.execute!(
      { id: created.data.id },
      execOpts,
    )) as ToolResult<{
      status: string;
      confirmationId: string;
      taskId: string;
      reused: boolean;
    }>;
    expect(delReq.ok).toBe(true);
    if (delReq.ok) {
      expect(delReq.data.status).toBe("confirmation_required");
      expect(delReq.data.taskId).toBe(created.data.id);
      expect(delReq.data.confirmationId).toBeTruthy();
      expect(delReq.data.reused).toBe(false);
    }
    expect(rows).toHaveLength(1);
    expect(pendingRows).toHaveLength(1);

    const delReqAgain = (await tools.deleteTask.execute!(
      { id: created.data.id },
      execOpts,
    )) as ToolResult<{
      status: string;
      confirmationId: string;
      reused: boolean;
    }>;
    expect(delReqAgain.ok).toBe(true);
    if (delReqAgain.ok && delReq.ok) {
      expect(delReqAgain.data.confirmationId).toBe(delReq.data.confirmationId);
      expect(delReqAgain.data.reused).toBe(true);
    }
    expect(pendingRows).toHaveLength(1);

    const completed = (await tools.completeTask.execute!(
      { id: created.data.id },
      execOpts,
    )) as ToolResult<{ completed: boolean }>;
    expect(completed.ok).toBe(true);
    if (completed.ok) {
      expect(completed.data.completed).toBe(true);
    }

    // User isolation: user-b cannot access user-a's task through tools
    const otherTools = buildTaskTools(
      { ...dummyCtx, userId: "user-b" },
      service,
      confirmationService,
    );
    const crossRead = (await otherTools.getTaskById.execute!(
      { id: created.data.id },
      execOpts,
    )) as ToolResult<unknown>;
    expect(crossRead.ok).toBe(false);
    if (!crossRead.ok) {
      expect(crossRead.error.code).toBe("NOT_FOUND");
    }
  });
});
