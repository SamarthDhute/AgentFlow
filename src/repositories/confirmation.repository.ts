import { and, desc, eq, gt, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  pendingActions,
  type PendingActionPayload,
  type PendingActionRow,
} from "@/db/schema";

export type PendingActionStatus = PendingActionRow["status"];

export interface CreatePendingActionRecord {
  userId: string;
  conversationId: string | null;
  actionType: string;
  payload: PendingActionPayload;
  expiresAt: Date;
  now: Date;
}

export interface ConfirmationRepository {
  create(record: CreatePendingActionRecord): Promise<PendingActionRow>;
  findById(userId: string, id: string): Promise<PendingActionRow | null>;
  findActivePendingDelete(
    userId: string,
    taskId: string,
    now: Date,
  ): Promise<PendingActionRow | null>;
  markResolvedIfPending(
    userId: string,
    id: string,
    status: Exclude<PendingActionStatus, "PENDING">,
    resolvedAt: Date,
  ): Promise<PendingActionRow | null>;
}

export const confirmationRepository: ConfirmationRepository = {
  async create(record) {
    const db = getDb();
    const [row] = await db
      .insert(pendingActions)
      .values({
        userId: record.userId,
        conversationId: record.conversationId,
        actionType: record.actionType,
        payload: record.payload,
        status: "PENDING",
        createdAt: record.now,
        expiresAt: record.expiresAt,
      })
      .returning();

    if (!row) {
      throw new Error("Insert into pending_actions returned no row.");
    }
    return row;
  },

  async findById(userId, id) {
    const db = getDb();
    const [row] = await db
      .select()
      .from(pendingActions)
      .where(and(eq(pendingActions.id, id), eq(pendingActions.userId, userId)))
      .limit(1);

    return row ?? null;
  },

  async findActivePendingDelete(userId, taskId, now) {
    const db = getDb();
    const [row] = await db
      .select()
      .from(pendingActions)
      .where(
        and(
          eq(pendingActions.userId, userId),
          eq(pendingActions.actionType, "DELETE_TASK"),
          eq(pendingActions.status, "PENDING"),
          gt(pendingActions.expiresAt, now),
          sql`${pendingActions.payload}->>'taskId' = ${taskId}`,
        ),
      )
      .orderBy(desc(pendingActions.createdAt))
      .limit(1);

    return row ?? null;
  },

  async markResolvedIfPending(userId, id, status, resolvedAt) {
    const db = getDb();
    const [row] = await db
      .update(pendingActions)
      .set({
        status,
        resolvedAt,
      })
      .where(
        and(
          eq(pendingActions.id, id),
          eq(pendingActions.userId, userId),
          eq(pendingActions.status, "PENDING"),
        ),
      )
      .returning();

    return row ?? null;
  },
};
