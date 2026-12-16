import { and, asc, desc, eq, gte, ilike, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db/client";
import { tasks, type TaskRow } from "@/db/schema";
import type { SortOrder, TaskPriority, TaskSortBy, TaskStatusFilter } from "@/validation/task.schema";

export interface CreateTaskRecord {
  userId: string;
  title: string;
  description: string | null;
  dueDate: Date | null;
  priority: TaskPriority;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface UpdateTaskRecord {
  title?: string;
  description?: string | null;
  dueDate?: Date | null;
  priority?: TaskPriority;
  completed?: boolean;
  updatedAt: Date;
}

export interface ListTasksRepoFilter {
  status: TaskStatusFilter;
  priority?: TaskPriority;
  dueBefore?: Date;
  dueAfter?: Date;
  q?: string;
  sortBy: TaskSortBy;
  sortOrder: SortOrder;
  limit?: number;
}

export interface TaskRepository {
  create(data: CreateTaskRecord): Promise<TaskRow>;
  list(userId: string, filter: ListTasksRepoFilter): Promise<TaskRow[]>;
  findById(userId: string, id: string): Promise<TaskRow | null>;
  findRecentDuplicate(
    userId: string,
    title: string,
    dueDate: Date | null,
    since: Date,
  ): Promise<TaskRow | null>;
  update(userId: string, id: string, data: UpdateTaskRecord): Promise<TaskRow | null>;
  delete(userId: string, id: string): Promise<boolean>;
  markCompleted(userId: string, id: string, updatedAt: Date): Promise<TaskRow | null>;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function buildOrderBy(sortBy: TaskSortBy, sortOrder: SortOrder): SQL[] {
  if (sortBy === "dueDate") {
    const primary =
      sortOrder === "asc"
        ? sql`${tasks.dueDate} ASC NULLS LAST`
        : sql`${tasks.dueDate} DESC NULLS LAST`;
    return [primary, desc(tasks.createdAt)];
  }

  if (sortBy === "priority") {
    const rankExpr = sql`CASE ${tasks.priority} WHEN 'HIGH' THEN 3 WHEN 'MEDIUM' THEN 2 ELSE 1 END`;
    const primary = sortOrder === "asc" ? asc(rankExpr) : desc(rankExpr);
    return [primary, desc(tasks.createdAt)];
  }

  return [sortOrder === "asc" ? asc(tasks.createdAt) : desc(tasks.createdAt)];
}

export const taskRepository: TaskRepository = {
  async create(data) {
    const db = getDb();
    const [row] = await db
      .insert(tasks)
      .values({
        userId: data.userId,
        title: data.title,
        description: data.description,
        dueDate: data.dueDate,
        priority: data.priority,
        ...(data.createdAt ? { createdAt: data.createdAt } : {}),
        ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
      })
      .returning();

    if (!row) {
      throw new Error("Insert into tasks returned no row.");
    }
    return row;
  },

  async list(userId, filter) {
    const db = getDb();
    const conditions: SQL[] = [eq(tasks.userId, userId)];

    if (filter.status === "pending") {
      conditions.push(eq(tasks.completed, false));
    } else if (filter.status === "completed") {
      conditions.push(eq(tasks.completed, true));
    }

    if (filter.priority) {
      conditions.push(eq(tasks.priority, filter.priority));
    }

    if (filter.dueBefore) {
      conditions.push(lte(tasks.dueDate, filter.dueBefore));
    }

    if (filter.dueAfter) {
      conditions.push(gte(tasks.dueDate, filter.dueAfter));
    }

    if (filter.q && filter.q.length > 0) {
      const pattern = `%${escapeLikePattern(filter.q)}%`;
      const searchExpr = or(ilike(tasks.title, pattern), ilike(tasks.description, pattern));
      if (searchExpr) {
        conditions.push(searchExpr);
      }
    }

    const baseQuery = db
      .select()
      .from(tasks)
      .where(and(...conditions))
      .orderBy(...buildOrderBy(filter.sortBy, filter.sortOrder));

    if (filter.limit !== undefined) {
      return baseQuery.limit(filter.limit);
    }
    return baseQuery;
  },

  async findById(userId, id) {
    const db = getDb();
    const [row] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
      .limit(1);
    return row ?? null;
  },

  async findRecentDuplicate(userId, title, dueDate, since) {
    const db = getDb();
    const dueCondition = dueDate === null ? isNull(tasks.dueDate) : eq(tasks.dueDate, dueDate);

    const [row] = await db
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          eq(tasks.title, title),
          dueCondition,
          gte(tasks.createdAt, since),
        ),
      )
      .orderBy(desc(tasks.createdAt))
      .limit(1);

    return row ?? null;
  },

  async update(userId, id, data) {
    const db = getDb();
    const [row] = await db
      .update(tasks)
      .set(data)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
      .returning();
    return row ?? null;
  },

  async delete(userId, id) {
    const db = getDb();
    const deleted = await db
      .delete(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
      .returning({ id: tasks.id });
    return deleted.length > 0;
  },

  async markCompleted(userId, id, updatedAt) {
    const db = getDb();
    const [row] = await db
      .update(tasks)
      .set({ completed: true, updatedAt })
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
      .returning();
    return row ?? null;
  },
};
