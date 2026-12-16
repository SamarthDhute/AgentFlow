import { z } from "zod";
import { parseDueDateInput } from "@/lib/dates";

export const taskPrioritySchema = z.enum(["LOW", "MEDIUM", "HIGH"]);
export type TaskPriority = z.infer<typeof taskPrioritySchema>;

export const taskStatusFilterSchema = z.enum(["all", "pending", "completed"]);
export type TaskStatusFilter = z.infer<typeof taskStatusFilterSchema>;

export const taskSortBySchema = z.enum(["dueDate", "priority", "createdAt"]);
export type TaskSortBy = z.infer<typeof taskSortBySchema>;

export const sortOrderSchema = z.enum(["asc", "desc"]);
export type SortOrder = z.infer<typeof sortOrderSchema>;

export const isoDueDateSchema = z.string().refine(
  (value) => {
    try {
      parseDueDateInput(value);
      return true;
    } catch {
      return false;
    }
  },
  { message: "Must be a valid ISO 8601 date or date-time string." },
);

export const createTaskSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title is required.")
    .max(200, "Title must be at most 200 characters."),
  description: z
    .string()
    .max(2000, "Description must be at most 2000 characters.")
    .nullable()
    .optional(),
  dueDate: isoDueDateSchema.nullable().optional(),
  priority: taskPrioritySchema.default("MEDIUM"),
});

export type CreateTaskInput = z.input<typeof createTaskSchema>;
export type ParsedCreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateTaskFieldsShape = {
  title: z
    .string()
    .trim()
    .min(1, "Title cannot be empty.")
    .max(200, "Title must be at most 200 characters.")
    .optional(),
  description: z
    .string()
    .max(2000, "Description must be at most 2000 characters.")
    .nullable()
    .optional(),
  dueDate: isoDueDateSchema.nullable().optional(),
  priority: taskPrioritySchema.optional(),
  completed: z.boolean().optional(),
};

export const updateTaskSchema = z
  .object(updateTaskFieldsShape)
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "At least one field must be provided to update.",
  });

export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const listTasksQuerySchema = z.object({
  status: taskStatusFilterSchema.default("all"),
  priority: taskPrioritySchema.optional(),
  dueBefore: isoDueDateSchema.optional(),
  dueAfter: isoDueDateSchema.optional(),
  q: z
    .string()
    .trim()
    .max(200, "Search query must be at most 200 characters.")
    .optional(),
  sortBy: taskSortBySchema.default("createdAt"),
  sortOrder: sortOrderSchema.default("desc"),
  limit: z.coerce.number().int().positive().max(500).optional(),
});

export type ListTasksQuery = z.input<typeof listTasksQuerySchema>;
export type ParsedListTasksQuery = z.infer<typeof listTasksQuerySchema>;

export const taskIdSchema = z.string().uuid("Task id must be a valid UUID.");
