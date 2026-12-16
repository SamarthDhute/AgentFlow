import type { PendingActionRow } from "@/db/schema";
import { ConflictError, NotFoundError } from "@/lib/errors";
import {
  confirmationRepository,
  type ConfirmationRepository,
} from "@/repositories/confirmation.repository";
import {
  conversationRepository,
  type ConversationRepository,
} from "@/repositories/conversation.repository";
import { taskService, type TaskService } from "@/services/task.service";
import { confirmationIdSchema, type ConfirmationActionType } from "@/validation/confirmation.schema";
import { conversationIdSchema } from "@/validation/conversation.schema";
import { taskIdSchema } from "@/validation/task.schema";

export const CONFIRMATION_TTL_MS = 10 * 60 * 1000;
export const ACTION_DELETE_TASK: ConfirmationActionType = "DELETE_TASK";

export interface PendingConfirmationDto {
  id: string;
  userId: string;
  conversationId: string | null;
  actionType: string;
  taskId: string;
  title: string;
  status: PendingActionRow["status"];
  createdAt: string;
  expiresAt: string;
  resolvedAt: string | null;
}

export interface RequestDeleteResult {
  confirmation: PendingConfirmationDto;
  reused: boolean;
}

export interface ConfirmDeleteResult {
  confirmation: PendingConfirmationDto;
  deletedTaskId: string;
}

export interface CancelDeleteResult {
  confirmation: PendingConfirmationDto;
}

function toDto(row: PendingActionRow): PendingConfirmationDto {
  return {
    id: row.id,
    userId: row.userId,
    conversationId: row.conversationId,
    actionType: row.actionType,
    taskId: row.payload.taskId,
    title: row.payload.title,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
  };
}

export function formatOutcomeText(
  outcome: "CONFIRMED" | "CANCELLED" | "EXPIRED",
  row: PendingActionRow,
): string {
  const { taskId, title } = row.payload;
  const ref = `[ref:${row.id}]`;

  if (outcome === "CONFIRMED") {
    return `Confirmed: deleted task "${title}" (${taskId}). ${ref}`;
  }
  if (outcome === "CANCELLED") {
    return `Cancelled: kept task "${title}" (${taskId}); it was not deleted. ${ref}`;
  }
  return `Expired: confirmation to delete task "${title}" (${taskId}) expired after 10 minutes; nothing was deleted. ${ref}`;
}

export interface ConfirmationServiceDeps {
  confirmationRepo?: ConfirmationRepository;
  taskSvc?: TaskService;
  conversationRepo?: ConversationRepository;
  now?: () => Date;
}

export function createConfirmationService(deps: ConfirmationServiceDeps = {}) {
  const confirmationRepo = deps.confirmationRepo ?? confirmationRepository;
  const taskSvc = deps.taskSvc ?? taskService;
  const conversationRepo = deps.conversationRepo ?? conversationRepository;
  const now = deps.now ?? (() => new Date());

  async function recordOutcomeNote(
    userId: string,
    row: PendingActionRow,
    outcome: "CONFIRMED" | "CANCELLED" | "EXPIRED",
    currentTime: Date,
  ): Promise<void> {
    if (!row.conversationId) {
      return;
    }

    await conversationRepo.appendMessage({
      userId,
      conversationId: row.conversationId,
      role: "assistant",
      parts: [{ type: "text", text: formatOutcomeText(outcome, row) }],
      now: currentTime,
    });
  }

  async function assertPendingAndUnexpired(
    userId: string,
    confirmationId: string,
    currentTime: Date,
  ): Promise<PendingActionRow> {
    const validId = confirmationIdSchema.parse(confirmationId);
    const row = await confirmationRepo.findById(userId, validId);
    if (!row) {
      throw new NotFoundError("Confirmation request not found.");
    }

    if (row.status === "CONFIRMED") {
      throw new ConflictError("This confirmation has already been used.");
    }
    if (row.status === "CANCELLED") {
      throw new ConflictError("This confirmation was cancelled.");
    }
    if (row.status === "EXPIRED") {
      throw new ConflictError("This confirmation has expired.");
    }

    if (row.expiresAt.getTime() <= currentTime.getTime()) {
      const expired = await confirmationRepo.markResolvedIfPending(
        userId,
        validId,
        "EXPIRED",
        currentTime,
      );
      if (expired) {
        await recordOutcomeNote(userId, expired, "EXPIRED", currentTime);
      }
      throw new ConflictError("This confirmation has expired.");
    }

    return row;
  }

  return {
    async requestDeleteTask(
      userId: string,
      taskId: string,
      conversationId?: string | null,
    ): Promise<RequestDeleteResult> {
      const validTaskId = taskIdSchema.parse(taskId);
      const validConversationId = conversationId ? conversationIdSchema.parse(conversationId) : null;
      const currentTime = now();

      const task = await taskSvc.getById(userId, validTaskId);

      // FR-SAFE-007: reuse an existing non-expired PENDING delete action for this user + task
      const existing = await confirmationRepo.findActivePendingDelete(userId, task.id, currentTime);
      if (existing) {
        return {
          confirmation: toDto(existing),
          reused: true,
        };
      }

      const expiresAt = new Date(currentTime.getTime() + CONFIRMATION_TTL_MS);
      const created = await confirmationRepo.create({
        userId,
        conversationId: validConversationId,
        actionType: ACTION_DELETE_TASK,
        payload: {
          taskId: task.id,
          title: task.title,
        },
        expiresAt,
        now: currentTime,
      });

      return {
        confirmation: toDto(created),
        reused: false,
      };
    },

    async confirm(userId: string, confirmationId: string): Promise<ConfirmDeleteResult> {
      const currentTime = now();
      const row = await assertPendingAndUnexpired(userId, confirmationId, currentTime);

      const claimed = await confirmationRepo.markResolvedIfPending(
        userId,
        row.id,
        "CONFIRMED",
        currentTime,
      );
      if (!claimed) {
        throw new ConflictError("This confirmation has already been resolved.");
      }

      await taskSvc.delete(userId, claimed.payload.taskId);
      await recordOutcomeNote(userId, claimed, "CONFIRMED", currentTime);

      return {
        confirmation: toDto(claimed),
        deletedTaskId: claimed.payload.taskId,
      };
    },

    async cancel(userId: string, confirmationId: string): Promise<CancelDeleteResult> {
      const currentTime = now();
      const row = await assertPendingAndUnexpired(userId, confirmationId, currentTime);

      const cancelled = await confirmationRepo.markResolvedIfPending(
        userId,
        row.id,
        "CANCELLED",
        currentTime,
      );
      if (!cancelled) {
        throw new ConflictError("This confirmation has already been resolved.");
      }

      await recordOutcomeNote(userId, cancelled, "CANCELLED", currentTime);

      return {
        confirmation: toDto(cancelled),
      };
    },
  };
}

export type ConfirmationService = ReturnType<typeof createConfirmationService>;

export const confirmationService = createConfirmationService();
