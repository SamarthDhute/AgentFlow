import { tool } from "ai";
import { z } from "zod";
import type { AgentContext } from "@/agent/context";
import { ok, toToolError } from "@/agent/result";
import type { TaskService } from "@/services/task.service";
import { taskIdSchema } from "@/validation/task.schema";

const completeTaskInputSchema = z.object({
  id: taskIdSchema.describe("UUID of the task to mark as completed."),
});

export function makeCompleteTaskTool(ctx: AgentContext, service: TaskService) {
  return tool({
    description:
      "Mark an existing task as completed by id. Safe to call even if the task is already completed.",
    inputSchema: completeTaskInputSchema,
    execute: async (input) => {
      try {
        const valid = completeTaskInputSchema.parse(input);
        const task = await service.complete(ctx.userId, valid.id);
        return ok(task);
      } catch (error) {
        return toToolError(error);
      }
    },
  });
}
