import { tool } from "ai";
import type { AgentContext } from "@/agent/context";
import { ok, toToolError } from "@/agent/result";
import type { TaskService } from "@/services/task.service";
import { createTaskSchema } from "@/validation/task.schema";

export function makeCreateTaskTool(ctx: AgentContext, service: TaskService) {
  return tool({
    description:
      "Create a new task for the user. Use when the user asks to add, create, or schedule a task. " +
      "dueDate must be ISO 8601 (YYYY-MM-DD for date-only, which defaults to 11:59 PM in the user's timezone, or YYYY-MM-DDTHH:mm:ss+05:30 / Z). " +
      "priority must be LOW, MEDIUM (default), or HIGH.",
    inputSchema: createTaskSchema,
    execute: async (input) => {
      try {
        const validated = createTaskSchema.parse(input);
        const task = await service.create(ctx.userId, validated);
        return ok(task);
      } catch (error) {
        return toToolError(error);
      }
    },
  });
}
