import { tool } from "ai";
import { z } from "zod";
import type { AgentContext } from "@/agent/context";
import { ok, toToolError } from "@/agent/result";
import type { TaskService } from "@/services/task.service";
import { taskIdSchema } from "@/validation/task.schema";

const deleteTaskInputSchema = z.object({
  id: taskIdSchema.describe("UUID of the task the user wants to delete."),
});

export function makeDeleteTaskTool(ctx: AgentContext, service: TaskService) {
  return tool({
    description:
      "Request deletion of a task by id. This NEVER deletes the task immediately; it verifies the task exists and returns a confirmation_required status so the user can explicitly confirm.",
    inputSchema: deleteTaskInputSchema,
    execute: async (input) => {
      try {
        const valid = deleteTaskInputSchema.parse(input);
        const task = await service.getById(ctx.userId, valid.id);
        // Phase 3 returns confirmation_required without deleting; full pending_actions flow arrives in Phase 6.
        return ok({
          status: "confirmation_required" as const,
          taskId: task.id,
          title: task.title,
          summary: `Confirmation required to delete task "${task.title}". Nothing has been deleted yet.`,
        });
      } catch (error) {
        return toToolError(error);
      }
    },
  });
}
