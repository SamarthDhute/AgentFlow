import type { TaskRow } from "@/db/schema";
import { formatDateTime12Hour, isTaskOverdue, parseDueDateInput } from "@/lib/dates";
import { NotFoundError } from "@/lib/errors";
import { taskRepository, type TaskRepository, type UpdateTaskRecord } from "@/repositories/task.repository";
import {
  createTaskSchema,
  listTasksQuerySchema,
  taskIdSchema,
  updateTaskSchema,
  type CreateTaskInput,
  type ListTasksQuery,
  type TaskPriority,
  type UpdateTaskInput,
} from "@/validation/task.schema";

const DUPLICATE_WINDOW_MS = 60_000;

export interface TaskDto {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  completed: boolean;
  dueDate: string | null;
  dueDateFormatted: string | null;
  overdue: boolean;
  priority: TaskPriority;
  createdAt: string;
  updatedAt: string;
}

function toTaskDto(row: TaskRow, now: Date): TaskDto {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    description: row.description,
    completed: row.completed,
    dueDate: row.dueDate ? row.dueDate.toISOString() : null,
    dueDateFormatted: row.dueDate ? formatDateTime12Hour(row.dueDate) : null,
    overdue: isTaskOverdue(row.dueDate, row.completed, now),
    priority: row.priority,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createTaskService(
  repo: TaskRepository = taskRepository,
  now: () => Date = () => new Date(),
) {
  return {
    async create(userId: string, input: CreateTaskInput): Promise<TaskDto> {
      const parsed = createTaskSchema.parse(input);
      const currentTime = now();
      const dueDate = parsed.dueDate ? parseDueDateInput(parsed.dueDate) : null;
      const description = parsed.description ?? null;

      // FR-TASK-011: return existing task if created with same user, trimmed title, and dueDate within 60s
      const windowStart = new Date(currentTime.getTime() - DUPLICATE_WINDOW_MS);
      const existing = await repo.findRecentDuplicate(userId, parsed.title, dueDate, windowStart);
      if (existing) {
        return toTaskDto(existing, currentTime);
      }

      const created = await repo.create({
        userId,
        title: parsed.title,
        description,
        dueDate,
        priority: parsed.priority,
        createdAt: currentTime,
        updatedAt: currentTime,
      });

      return toTaskDto(created, currentTime);
    },

    async list(userId: string, query: ListTasksQuery = {}): Promise<TaskDto[]> {
      const parsed = listTasksQuerySchema.parse(query);
      const currentTime = now();

      const rows = await repo.list(userId, {
        status: parsed.status,
        priority: parsed.priority,
        dueBefore: parsed.dueBefore ? parseDueDateInput(parsed.dueBefore) : undefined,
        dueAfter: parsed.dueAfter ? parseDueDateInput(parsed.dueAfter) : undefined,
        q: parsed.q,
        sortBy: parsed.sortBy,
        sortOrder: parsed.sortOrder,
        limit: parsed.limit,
      });

      return rows.map((row) => toTaskDto(row, currentTime));
    },

    async getById(userId: string, id: string): Promise<TaskDto> {
      const validId = taskIdSchema.parse(id);
      const row = await repo.findById(userId, validId);
      if (!row) {
        throw new NotFoundError("Task not found.");
      }
      return toTaskDto(row, now());
    },

    async update(userId: string, id: string, input: UpdateTaskInput): Promise<TaskDto> {
      const validId = taskIdSchema.parse(id);
      const parsed = updateTaskSchema.parse(input);
      const currentTime = now();

      const patch: UpdateTaskRecord = {
        updatedAt: currentTime,
      };

      if (parsed.title !== undefined) {
        patch.title = parsed.title;
      }
      if (parsed.description !== undefined) {
        patch.description = parsed.description;
      }
      if (parsed.dueDate !== undefined) {
        patch.dueDate = parsed.dueDate === null ? null : parseDueDateInput(parsed.dueDate);
      }
      if (parsed.priority !== undefined) {
        patch.priority = parsed.priority;
      }
      if (parsed.completed !== undefined) {
        patch.completed = parsed.completed;
      }

      const updated = await repo.update(userId, validId, patch);
      if (!updated) {
        throw new NotFoundError("Task not found.");
      }
      return toTaskDto(updated, currentTime);
    },

    async delete(userId: string, id: string): Promise<void> {
      const validId = taskIdSchema.parse(id);
      const deleted = await repo.delete(userId, validId);
      if (!deleted) {
        throw new NotFoundError("Task not found.");
      }
    },

    async complete(userId: string, id: string): Promise<TaskDto> {
      const validId = taskIdSchema.parse(id);
      const currentTime = now();
      const updated = await repo.markCompleted(userId, validId, currentTime);
      if (!updated) {
        throw new NotFoundError("Task not found.");
      }
      return toTaskDto(updated, currentTime);
    },

    async getPending(userId: string, limit?: number): Promise<TaskDto[]> {
      return this.list(userId, {
        status: "pending",
        sortBy: "dueDate",
        sortOrder: "asc",
        ...(limit !== undefined ? { limit } : {}),
      });
    },
  };
}

export type TaskService = ReturnType<typeof createTaskService>;

export const taskService = createTaskService();
