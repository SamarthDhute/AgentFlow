import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { toolCallLogs, type NewToolCallLogRow, type ToolCallLogRow } from "@/db/schema";

export interface ToolCallLogEntryInput {
  userId: string;
  conversationId: string | null;
  messageId: string | null;
  stepIndex: number;
  toolName: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  status: "success" | "error";
  durationMs: number;
  createdAt?: Date;
}

export interface ToolCallLogRepository {
  createMany(entries: ToolCallLogEntryInput[]): Promise<ToolCallLogRow[]>;
  listByConversation(userId: string, conversationId: string): Promise<ToolCallLogRow[]>;
}

export const toolCallLogRepository: ToolCallLogRepository = {
  async createMany(entries) {
    if (entries.length === 0) {
      return [];
    }

    const db = getDb();
    const values: NewToolCallLogRow[] = entries.map((entry) => ({
      userId: entry.userId,
      conversationId: entry.conversationId,
      messageId: entry.messageId,
      stepIndex: entry.stepIndex,
      toolName: entry.toolName,
      arguments: entry.arguments,
      result: entry.result,
      status: entry.status,
      durationMs: Math.max(0, Math.round(entry.durationMs)),
      ...(entry.createdAt ? { createdAt: entry.createdAt } : {}),
    }));

    return db.insert(toolCallLogs).values(values).returning();
  },

  async listByConversation(userId, conversationId) {
    const db = getDb();
    return db
      .select()
      .from(toolCallLogs)
      .where(
        and(
          eq(toolCallLogs.userId, userId),
          eq(toolCallLogs.conversationId, conversationId),
        ),
      )
      .orderBy(asc(toolCallLogs.createdAt), asc(toolCallLogs.stepIndex), asc(toolCallLogs.id));
  },
};
