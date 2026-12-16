import { tool } from "ai";
import { z } from "zod";
import type { AgentContext } from "@/agent/context";
import { ok, toToolError } from "@/agent/result";
import type { TaskService } from "@/services/task.service";
import {
  isoDueDateSchema,
  taskPrioritySchema,
  taskStatusFilterSchema,
} from "@/validation/task.schema";

const getAllTasksInputSchema = z.object({
  status: taskStatusFilterSchema
    .optional()
    .describe("Filter by status: 'all', 'pending', or 'completed'. Defaults to 'all'."),
  priority: taskPrioritySchema
    .optional()
    .describe("Optional priority filter: 'LOW', 'MEDIUM', or 'HIGH'."),
  dueBefore: isoDueDateSchema
    .optional()
    .describe("Return tasks due at or before this ISO 8601 date or date-time."),
  dueAfter: isoDueDateSchema
    .optional()
    .describe("Return tasks due at or after this ISO 8601 date or date-time."),
  search: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe("Search text matched against task title and description."),
  limit: z.number().int().positive().max(500).optional().describe("Maximum tasks to return."),
});

export function makeGetAllTasksTool(ctx: AgentContext, service: TaskService) {
  return tool({
    description:
      "List or search the user's tasks with optional status, priority, date range, and search filters. " +
      "Always call this first with 'search' when the user refers to a task by name so you can find its exact id.",
    inputSchema: getAllTasksInputSchema,
    execute: async (input) => {
      try {
        const valid = getAllTasksInputSchema.parse(input);
        const tasks = await service.list(ctx.userId, {
          status: valid.status,
          priority: valid.priority,
          dueBefore: valid.dueBefore,
          dueAfter: valid.dueAfter,
          q: valid.search,
          limit: valid.limit,
        });
        return ok({ tasks, count: tasks.length });
      } catch (error) {
        return toToolError(error);
      }
    },
  });
}
