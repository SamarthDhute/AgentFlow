import { describe, expect, it } from "vitest";
import type { TaskRow } from "@/db/schema";
import { NotFoundError } from "@/lib/errors";
import type {
  CreateTaskRecord,
  ListTasksRepoFilter,
  TaskRepository,
  UpdateTaskRecord,
} from "@/repositories/task.repository";
import { createTaskService } from "@/services/task.service";

function createInMemoryTaskRepo(): { repo: TaskRepository; rows: TaskRow[] } {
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
      if (filter.dueBefore) {
        const before = filter.dueBefore.getTime();
        result = result.filter((r) => r.dueDate !== null && r.dueDate.getTime() <= before);
      }
      if (filter.dueAfter) {
        const after = filter.dueAfter.getTime();
        result = result.filter((r) => r.dueDate !== null && r.dueDate.getTime() >= after);
      }
      if (filter.q) {
        const q = filter.q.toLowerCase();
        result = result.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            (r.description?.toLowerCase().includes(q) ?? false),
        );
      }
      if (filter.limit !== undefined) {
        result = result.slice(0, filter.limit);
      }
      return result;
    },

    async findById(userId: string, id: string): Promise<TaskRow | null> {
      return rows.find((r) => r.id === id && r.userId === userId) ?? null;
    },

    async findRecentDuplicate(
      userId: string,
      title: string,
      dueDate: Date | null,
      since: Date,
    ): Promise<TaskRow | null> {
      return (
        rows.find(
          (r) =>
            r.userId === userId &&
            r.title === title &&
            (dueDate === null
              ? r.dueDate === null
              : r.dueDate?.getTime() === dueDate.getTime()) &&
            r.createdAt.getTime() >= since.getTime(),
        ) ?? null
      );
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

  return { repo, rows };
}

describe("TaskService unit tests (FR-TASK-001 to FR-TASK-013)", () => {
  it("creates a task with defaults and applies 11:59 PM rule for date-only dueDate (FR-TASK-001, FR-TASK-012)", async () => {
    const { repo } = createInMemoryTaskRepo();
    let now = new Date("2026-12-18T08:00:00.000Z"); // 1:30 PM IST
    const service = createTaskService(repo, () => now);

    const created = await service.create("user-1", {
      title: "  Prepare report  ",
      dueDate: "2026-12-18",
    });

    expect(created.title).toBe("Prepare report");
    expect(created.priority).toBe("MEDIUM");
    expect(created.completed).toBe(false);
    // 23:59 Asia/Kolkata == 18:29 UTC
    expect(created.dueDate).toBe("2026-12-18T18:29:00.000Z");
    expect(created.dueDateFormatted).toContain("11:59 PM");
    expect(created.overdue).toBe(false);

    // Move clock past 11:59 PM IST -> overdue becomes true (FR-TASK-013)
    now = new Date("2026-12-18T18:31:00.000Z");
    const fetched = await service.getById("user-1", created.id);
    expect(fetched.overdue).toBe(true);
  });

  it("deduplicates identical creates within 60 seconds and allows after 60s (FR-TASK-011)", async () => {
    const { repo, rows } = createInMemoryTaskRepo();
    let now = new Date("2026-12-15T10:00:00.000Z");
    const service = createTaskService(repo, () => now);

    const first = await service.create("user-1", {
      title: "Buy milk",
      dueDate: "2026-12-18",
    });

    // 30 seconds later with extra whitespace -> returns same task
    now = new Date("2026-12-15T10:00:30.000Z");
    const duplicate = await service.create("user-1", {
      title: "  Buy milk  ",
      dueDate: "2026-12-18",
    });

    expect(duplicate.id).toBe(first.id);
    expect(rows).toHaveLength(1);

    // 61 seconds after original -> creates a second row
    now = new Date("2026-12-15T10:01:01.000Z");
    const second = await service.create("user-1", {
      title: "Buy milk",
      dueDate: "2026-12-18",
    });

    expect(second.id).not.toBe(first.id);
    expect(rows).toHaveLength(2);
  });

  it("enforces user isolation on getById, update, complete, and delete (FR-TASK-010)", async () => {
    const { repo } = createInMemoryTaskRepo();
    const service = createTaskService(repo);
    const task = await service.create("user-a", { title: "Private task" });

    await expect(service.getById("user-b", task.id)).rejects.toThrow(NotFoundError);
    await expect(service.update("user-b", task.id, { title: "Hacked" })).rejects.toThrow(
      NotFoundError,
    );
    await expect(service.complete("user-b", task.id)).rejects.toThrow(NotFoundError);
    await expect(service.delete("user-b", task.id)).rejects.toThrow(NotFoundError);
  });

  it("updates partial fields, clears dueDate on null, and allows repeatable complete (FR-TASK-004, FR-TASK-006)", async () => {
    const { repo } = createInMemoryTaskRepo();
    let now = new Date("2026-12-15T10:00:00.000Z");
    const service = createTaskService(repo, () => now);

    const created = await service.create("user-1", {
      title: "Call mom",
      dueDate: "2026-12-18",
      priority: "LOW",
    });

    now = new Date("2026-12-15T10:05:00.000Z");
    const updated = await service.update("user-1", created.id, {
      priority: "HIGH",
      dueDate: null,
    });
    expect(updated.title).toBe("Call mom");
    expect(updated.priority).toBe("HIGH");
    expect(updated.dueDate).toBeNull();
    expect(updated.updatedAt).toBe("2026-12-15T10:05:00.000Z");

    const completedOnce = await service.complete("user-1", created.id);
    expect(completedOnce.completed).toBe(true);

    // Repeating complete must not fail (FR-TASK-006)
    const completedTwice = await service.complete("user-1", created.id);
    expect(completedTwice.completed).toBe(true);
  });

  it("lists pending tasks and deletes owned task (FR-TASK-005, FR-TASK-007)", async () => {
    const { repo } = createInMemoryTaskRepo();
    const service = createTaskService(repo);

    const t1 = await service.create("user-1", { title: "Pending one", priority: "HIGH" });
    const t2 = await service.create("user-1", { title: "Done one" });
    await service.complete("user-1", t2.id);

    const pending = await service.getPending("user-1");
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).toBe(t1.id);

    await service.delete("user-1", t1.id);
    await expect(service.getById("user-1", t1.id)).rejects.toThrow(NotFoundError);
  });
});
