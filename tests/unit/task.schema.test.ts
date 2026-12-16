import { describe, expect, it } from "vitest";
import {
  createTaskSchema,
  listTasksQuerySchema,
  taskIdSchema,
  updateTaskSchema,
} from "@/validation/task.schema";

describe("task validation schemas (FR-TASK-001, FR-TASK-004, FR-TASK-008)", () => {
  it("validates createTaskSchema with defaults and trims title", () => {
    const parsed = createTaskSchema.parse({ title: "  Buy milk  " });
    expect(parsed.title).toBe("Buy milk");
    expect(parsed.priority).toBe("MEDIUM");
  });

  it("rejects empty title and invalid dueDate", () => {
    const emptyTitle = createTaskSchema.safeParse({ title: "   " });
    expect(emptyTitle.success).toBe(false);

    const badDate = createTaskSchema.safeParse({ title: "Test", dueDate: "2026-02-30" });
    expect(badDate.success).toBe(false);
  });

  it("rejects empty updateTaskSchema body and allows clearing dueDate with null", () => {
    expect(updateTaskSchema.safeParse({}).success).toBe(false);

    const cleared = updateTaskSchema.parse({ dueDate: null });
    expect(cleared.dueDate).toBeNull();
  });

  it("applies defaults to listTasksQuerySchema and validates UUIDs", () => {
    const query = listTasksQuerySchema.parse({});
    expect(query.status).toBe("all");
    expect(query.sortBy).toBe("createdAt");
    expect(query.sortOrder).toBe("desc");

    expect(taskIdSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(taskIdSchema.safeParse("550e8400-e29b-41d4-a716-446655440000").success).toBe(true);
  });
});
