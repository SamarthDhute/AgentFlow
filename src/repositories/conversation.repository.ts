import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  conversations,
  messages,
  type ConversationRow,
  type MessageRow,
} from "@/db/schema";

export type MessageRole = "user" | "assistant";

export interface ConversationWithMessages {
  conversation: ConversationRow;
  messages: MessageRow[];
}

export interface AppendMessageRecord {
  userId: string;
  conversationId: string;
  role: MessageRole;
  parts: Array<Record<string, unknown>>;
  autoTitle?: string | null;
  now: Date;
}

export interface ConversationRepository {
  create(userId: string, title?: string | null, now?: Date): Promise<ConversationRow>;
  list(userId: string): Promise<ConversationRow[]>;
  findById(userId: string, id: string): Promise<ConversationRow | null>;
  findWithMessages(userId: string, id: string): Promise<ConversationWithMessages | null>;
  rename(userId: string, id: string, title: string, now: Date): Promise<ConversationRow | null>;
  delete(userId: string, id: string): Promise<boolean>;
  appendMessage(record: AppendMessageRecord): Promise<MessageRow | null>;
}

export const conversationRepository: ConversationRepository = {
  async create(userId, title = null, now = new Date()) {
    const db = getDb();
    const [row] = await db
      .insert(conversations)
      .values({
        userId,
        title,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!row) {
      throw new Error("Insert into conversations returned no row.");
    }
    return row;
  },

  async list(userId) {
    const db = getDb();
    return db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, userId))
      .orderBy(desc(conversations.updatedAt), desc(conversations.createdAt));
  },

  async findById(userId, id) {
    const db = getDb();
    const [row] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);
    return row ?? null;
  },

  async findWithMessages(userId, id) {
    const db = getDb();
    const [conversation] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .limit(1);

    if (!conversation) {
      return null;
    }

    const messageRows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(asc(messages.createdAt), asc(messages.id));

    return {
      conversation,
      messages: messageRows,
    };
  },

  async rename(userId, id, title, now) {
    const db = getDb();
    const [row] = await db
      .update(conversations)
      .set({ title, updatedAt: now })
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .returning();
    return row ?? null;
  },

  async delete(userId, id) {
    const db = getDb();
    const deleted = await db
      .delete(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .returning({ id: conversations.id });
    return deleted.length > 0;
  },

  async appendMessage(record) {
    const db = getDb();
    return db.transaction(async (tx) => {
      const [conv] = await tx
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, record.conversationId), eq(conversations.userId, record.userId)))
        .limit(1);

      if (!conv) {
        return null;
      }

      const [inserted] = await tx
        .insert(messages)
        .values({
          conversationId: record.conversationId,
          role: record.role,
          parts: record.parts,
          createdAt: record.now,
        })
        .returning();

      const shouldSetTitle =
        !conv.title && record.role === "user" && record.autoTitle && record.autoTitle.trim().length > 0;

      await tx
        .update(conversations)
        .set({
          updatedAt: record.now,
          ...(shouldSetTitle ? { title: record.autoTitle!.trim() } : {}),
        })
        .where(eq(conversations.id, record.conversationId));

      return inserted ?? null;
    });
  },
};
