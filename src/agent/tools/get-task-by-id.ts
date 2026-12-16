import { tool } from "ai";
import { z } from "zod";
import type { AgentContext } from "@/agent/context";
import { ok, toToolError } from "@/agent/result";
import type { TaskService } from "@/services/task.service";
import { taskIdSchema } from "@/validation/task.schema";

const getTaskByIdInputSchema = z.object({
  id: taskIdSchema.describe("UUID of the task to fetch."),
});

export function makeGetTaskByIdTool(ctx: AgentContext, service: TaskService) {
  return tool({
    description: "Fetch full details of a single task by its UUID id.",
    inputSchema: getTaskByIdInputSchema,
    execute: async (input) => {
      try {
        const valid = getTaskByIdInputSchema.parse(input);
        const task = await service.getById(ctx.userId, valid.id);
        return ok(task);
      } catch (error) {
        return toToolError(error);
      }
    },
  });
}
