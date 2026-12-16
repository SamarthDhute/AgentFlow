import { tool } from "ai";
import { z } from "zod";
import type { AgentContext } from "@/agent/context";
import { ok, toToolError } from "@/agent/result";
import type { TaskService } from "@/services/task.service";

const getPendingTasksInputSchema = z.object({
  limit: z
    .number()
    .int()
    .positive()
    .max(500)
    .optional()
    .describe("Optional maximum number of pending tasks to return."),
});

export function makeGetPendingTasksTool(ctx: AgentContext, service: TaskService) {
  return tool({
    description:
      "List pending (incomplete) tasks ordered by earliest due date first. Use when the user asks what is pending, due, or overdue.",
    inputSchema: getPendingTasksInputSchema,
    execute: async (input) => {
      try {
        const valid = getPendingTasksInputSchema.parse(input);
        const tasks = await service.getPending(ctx.userId, valid.limit);
        return ok({ tasks, count: tasks.length });
      } catch (error) {
        return toToolError(error);
      }
    },
  });
}
