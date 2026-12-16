import { tool } from "ai";
import { z } from "zod";
import type { AgentContext } from "@/agent/context";
import { ok, toToolError } from "@/agent/result";
import { confirmationService, type ConfirmationService } from "@/services/confirmation.service";
import { taskIdSchema } from "@/validation/task.schema";

const deleteTaskInputSchema = z.object({
  id: taskIdSchema.describe("UUID of the task the user wants to delete."),
});

export function makeDeleteTaskTool(
  ctx: AgentContext,
  service: ConfirmationService = confirmationService,
) {
  return tool({
    description:
      "Request deletion of a task by id. This NEVER deletes the task immediately; it creates or reuses a pending confirmation action (expiring in 10 minutes) so the user can explicitly Confirm or Cancel.",
    inputSchema: deleteTaskInputSchema,
    execute: async (input) => {
      try {
        const valid = deleteTaskInputSchema.parse(input);
        const { confirmation, reused } = await service.requestDeleteTask(
          ctx.userId,
          valid.id,
          ctx.conversationId ?? null,
        );

        return ok({
          status: "confirmation_required" as const,
          confirmationId: confirmation.id,
          taskId: confirmation.taskId,
          title: confirmation.title,
          expiresAt: confirmation.expiresAt,
          reused,
          summary: `Confirmation required to delete task "${confirmation.title}". Nothing has been deleted yet.`,
        });
      } catch (error) {
        return toToolError(error);
      }
    },
  });
}
