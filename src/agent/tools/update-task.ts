import { tool } from "ai";
import { z } from "zod";
import type { AgentContext } from "@/agent/context";
import { ok, toToolError } from "@/agent/result";
import type { TaskService } from "@/services/task.service";
import {
  taskIdSchema,
  updateTaskFieldsShape,
  updateTaskSchema,
} from "@/validation/task.schema";

const updateTaskInputSchema = z.object({
  id: taskIdSchema.describe("UUID of the task to update."),
  title: updateTaskFieldsShape.title.describe("New title (1-200 chars)."),
  description: updateTaskFieldsShape.description.describe("New description or null to clear."),
  dueDate: updateTaskFieldsShape.dueDate.describe(
    "New ISO 8601 date or date-time, or null to clear the due date.",
  ),
  priority: updateTaskFieldsShape.priority.describe("New priority: LOW, MEDIUM, or HIGH."),
});

export function makeUpdateTaskTool(ctx: AgentContext, service: TaskService) {
  return tool({
    description:
      "Update one or more fields of an existing task by id (title, description, dueDate, or priority). " +
      "At least one field besides id must be provided. Pass dueDate: null to clear the due date.",
    inputSchema: updateTaskInputSchema,
    execute: async (input) => {
      try {
        const parsed = updateTaskInputSchema.parse(input);
        const patch = updateTaskSchema.parse({
          title: parsed.title,
          description: parsed.description,
          dueDate: parsed.dueDate,
          priority: parsed.priority,
        });
        const updated = await service.update(ctx.userId, parsed.id, patch);
        return ok(updated);
      } catch (error) {
        return toToolError(error);
      }
    },
  });
}
