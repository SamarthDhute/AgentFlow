import type { AgentContext } from "@/agent/context";
import { confirmationService, type ConfirmationService } from "@/services/confirmation.service";
import { taskService, type TaskService } from "@/services/task.service";
import { makeCompleteTaskTool } from "./complete-task";
import { makeCreateTaskTool } from "./create-task";
import { makeDeleteTaskTool } from "./delete-task";
import { makeGetAllTasksTool } from "./get-all-tasks";
import { makeGetPendingTasksTool } from "./get-pending-tasks";
import { makeGetTaskByIdTool } from "./get-task-by-id";
import { makeUpdateTaskTool } from "./update-task";

export function buildTaskTools(
  ctx: AgentContext,
  service: TaskService = taskService,
  confirmService: ConfirmationService = confirmationService,
) {
  return {
    createTask: makeCreateTaskTool(ctx, service),
    getAllTasks: makeGetAllTasksTool(ctx, service),
    getTaskById: makeGetTaskByIdTool(ctx, service),
    updateTask: makeUpdateTaskTool(ctx, service),
    deleteTask: makeDeleteTaskTool(ctx, confirmService),
    completeTask: makeCompleteTaskTool(ctx, service),
    getPendingTasks: makeGetPendingTasksTool(ctx, service),
  };
}

export type TaskToolSet = ReturnType<typeof buildTaskTools>;
