import { describe, expect, it } from "vitest";
import type { ConversationRow, MessageRow, PendingActionRow, TaskRow } from "@/db/schema";
import { ConflictError, NotFoundError } from "@/lib/errors";
import type {
  ConfirmationRepository,
  CreatePendingActionRecord,
} from "@/repositories/confirmation.repository";
import type {
  AppendMessageRecord,
  ConversationRepository,
  ConversationWithMessages,
} from "@/repositories/conversation.repository";
import type {
  CreateTaskRecord,
  TaskRepository,
  UpdateTaskRecord,
} from "@/repositories/task.repository";
import {
  CONFIRMATION_TTL_MS,
  createConfirmationService,
} from "@/services/confirmation.service";
import { createTaskService } from "@/services/task.service";

function createTestHarness(initialTime = new Date("2026-12-16T10:00:00.000Z")) {
  let currentTime = initialTime;
  const tasksRows: TaskRow[] = [];
  const pendingRows: PendingActionRow[] = [];
  const messageRows: MessageRow[] = [];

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
      tasksRows.push(row);
      return row;
    },
    async list() {
      return tasksRows;
    },
    async findById(userId, id) {
      return tasksRows.find((r) => r.id === id && r.userId === userId) ?? null;
    },
    async findRecentDuplicate() {
      return null;
    },
    async update(userId, id, data: UpdateTaskRecord) {
      const idx = tasksRows.findIndex((r) => r.id === id && r.userId === userId);
      if (idx === -1) return null;
      const updated: TaskRow = { ...tasksRows[idx]!, ...data };
      tasksRows[idx] = updated;
      return updated;
    },
    async delete(userId, id) {
      const idx = tasksRows.findIndex((r) => r.id === id && r.userId === userId);
      if (idx === -1) return false;
      tasksRows.splice(idx, 1);
      return true;
    },
    async markCompleted() {
      return null;
    },
  };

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
    async findById(userId, id) {
      return pendingRows.find((r) => r.id === id && r.userId === userId) ?? null;
    },
    async findActivePendingDelete(userId, taskId, now) {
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

  const conversationRepo: ConversationRepository = {
    async create(): Promise<ConversationRow> {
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
    async appendMessage(record: AppendMessageRecord): Promise<MessageRow | null> {
      const msg: MessageRow = {
        id: crypto.randomUUID(),
        conversationId: record.conversationId,
        role: record.role,
        parts: record.parts,
        createdAt: record.now,
      };
      messageRows.push(msg);
      return msg;
    },
  };

  const taskSvc = createTaskService(taskRepo, () => currentTime);
  const service = createConfirmationService({
    confirmationRepo,
    taskSvc,
    conversationRepo,
    now: () => currentTime,
  });

  return {
    service,
    taskSvc,
    tasksRows,
    pendingRows,
    messageRows,
    advanceMs(ms: number) {
      currentTime = new Date(currentTime.getTime() + ms);
    },
  };
}

describe("ConfirmationService (FR-SAFE-001, 002, 007, 008)", () => {
  it("creates a pending delete action with 10-minute expiry, reuses active pending action, and deletes only on confirm", async () => {
    const h = createTestHarness();
    const convId = crypto.randomUUID();
    const task = await h.taskSvc.create("user-a", { title: "Pay rent", priority: "HIGH" });

    const req1 = await h.service.requestDeleteTask("user-a", task.id, convId);
    expect(req1.reused).toBe(false);
    expect(req1.confirmation.status).toBe("PENDING");
    expect(req1.confirmation.taskId).toBe(task.id);
    expect(h.tasksRows).toHaveLength(1);

    // Second request before expiry reuses the same pending action (FR-SAFE-007)
    const req2 = await h.service.requestDeleteTask("user-a", task.id, convId);
    expect(req2.reused).toBe(true);
    expect(req2.confirmation.id).toBe(req1.confirmation.id);
    expect(h.pendingRows).toHaveLength(1);

    // Another user cannot confirm or cancel (FR-SAFE-002)
    await expect(h.service.confirm("user-b", req1.confirmation.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );

    const confirmed = await h.service.confirm("user-a", req1.confirmation.id);
    expect(confirmed.confirmation.status).toBe("CONFIRMED");
    expect(confirmed.deletedTaskId).toBe(task.id);
    expect(h.tasksRows).toHaveLength(0);

    // D-10 outcome recorded in conversation (FR-SAFE-008)
    expect(h.messageRows).toHaveLength(1);
    expect(h.messageRows[0]?.parts[0]?.text).toContain("Confirmed:");
    expect(h.messageRows[0]?.parts[0]?.text).toContain(req1.confirmation.id);

    // Single-use: replay fails with ConflictError
    await expect(h.service.confirm("user-a", req1.confirmation.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(h.service.cancel("user-a", req1.confirmation.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("cancels cleanly without deleting and records D-10 cancel note (FR-SAFE-008)", async () => {
    const h = createTestHarness();
    const convId = crypto.randomUUID();
    const task = await h.taskSvc.create("user-a", { title: "Keep me" });

    const req = await h.service.requestDeleteTask("user-a", task.id, convId);
    const cancelled = await h.service.cancel("user-a", req.confirmation.id);

    expect(cancelled.confirmation.status).toBe("CANCELLED");
    expect(h.tasksRows).toHaveLength(1);
    expect(h.messageRows[0]?.parts[0]?.text).toContain("Cancelled:");

    await expect(h.service.confirm("user-a", req.confirmation.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("expires after 10 minutes, rejects confirm with ConflictError, preserves task, and records expiry (FR-SAFE-002, 008)", async () => {
    const h = createTestHarness();
    const convId = crypto.randomUUID();
    const task = await h.taskSvc.create("user-a", { title: "Timed task" });

    const req = await h.service.requestDeleteTask("user-a", task.id, convId);
    h.advanceMs(CONFIRMATION_TTL_MS + 1000);

    await expect(h.service.confirm("user-a", req.confirmation.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(h.pendingRows[0]?.status).toBe("EXPIRED");
    expect(h.tasksRows).toHaveLength(1);
    expect(h.messageRows[0]?.parts[0]?.text).toContain("Expired:");

    // New request after expiry creates a fresh pending action
    const reqAfterExpiry = await h.service.requestDeleteTask("user-a", task.id, convId);
    expect(reqAfterExpiry.reused).toBe(false);
    expect(reqAfterExpiry.confirmation.id).not.toBe(req.confirmation.id);
  });
});
