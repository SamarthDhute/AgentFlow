import type { UIMessage } from "ai";
import type { ConversationRow, MessageRow, ToolCallLogRow } from "@/db/schema";
import { NotFoundError } from "@/lib/errors";
import {
  conversationRepository,
  type ConversationRepository,
  type MessageRole,
} from "@/repositories/conversation.repository";
import {
  toolCallLogRepository,
  type ToolCallLogRepository,
} from "@/repositories/tool-call-log.repository";
import {
  conversationIdSchema,
  createConversationSchema,
  renameConversationSchema,
  type CreateConversationInput,
  type RenameConversationInput,
} from "@/validation/conversation.schema";

export interface ConversationDto {
  id: string;
  userId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedMessageDto {
  id: string;
  conversationId: string;
  role: MessageRole;
  parts: UIMessage["parts"];
  createdAt: string;
}

export interface ConversationDetailDto {
  conversation: ConversationDto;
  messages: PersistedMessageDto[];
}

export interface ToolCallLogDto {
  id: string;
  conversationId: string | null;
  messageId: string | null;
  stepIndex: number;
  toolName: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  status: "success" | "error";
  durationMs: number;
  createdAt: string;
}

export interface RecordToolCallLogInput {
  stepIndex: number;
  toolName: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  status: "success" | "error";
  durationMs: number;
}

function toConversationDto(row: ConversationRow): ConversationDto {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMessageDto(row: MessageRow): PersistedMessageDto {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: row.role,
    parts: row.parts as unknown as UIMessage["parts"],
    createdAt: row.createdAt.toISOString(),
  };
}

export function extractAutoTitle(parts: UIMessage["parts"]): string | null {
  const text = parts
    .filter((part): part is Extract<UIMessage["parts"][number], { type: "text" }> => part.type === "text")
    .map((part) => part.text)
    .join(" ")
    .trim()
    .replace(/\s+/g, " ");

  if (!text) return null;
  if (text.length <= 60) return text;
  return `${text.slice(0, 57)}...`;
}

function isToolPartType(part: Record<string, unknown>): boolean {
  const type = part.type;
  return typeof type === "string" && (type.startsWith("tool-") || type === "dynamic-tool");
}

function hasIncompleteToolCall(message: UIMessage): boolean {
  return message.parts.some((rawPart) => {
    const part = rawPart as Record<string, unknown>;
    if (!isToolPartType(part)) return false;
    return part.state === "input-streaming" || part.state === "input-available";
  });
}

function sanitizeMessagePartsForModel(message: UIMessage): UIMessage {
  if (message.role !== "assistant" || !hasIncompleteToolCall(message)) {
    return message;
  }

  // Drop incomplete tool calls from aborted runs while keeping completed tool calls and text
  const safeParts = message.parts.filter((rawPart) => {
    const part = rawPart as Record<string, unknown>;
    if (!isToolPartType(part)) return true;
    return part.state !== "input-streaming" && part.state !== "input-available";
  });

  if (safeParts.length === 0) {
    return {
      ...message,
      parts: [{ type: "text", text: "(Interrupted response)" }],
    };
  }

  return {
    ...message,
    parts: safeParts,
  };
}

/**
 * Trims history in whole user-initiated exchange groups so a tool call / assistant turn
 * is never orphaned from its user turn or split across a tool-call/result boundary (FR-CONV-008).
 */
export function trimMessagesInGroups<
  T extends { role: string; parts?: ReadonlyArray<Record<string, unknown>> },
>(messages: ReadonlyArray<T>, maxMessages: number): T[] {
  if (messages.length === 0) return [];
  if (maxMessages <= 0) return [];

  // Group into atomic exchanges: each group starts at a user message (or an assistant
  // message that contains a tool call / result pair together with its following tool messages).
  const groups: T[][] = [];
  let currentGroup: T[] = [];

  for (const msg of messages) {
    if (msg.role === "user") {
      if (currentGroup.length > 0) {
        groups.push(currentGroup);
      }
      currentGroup = [msg];
    } else {
      currentGroup.push(msg);
    }
  }
  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }

  // Keep as many complete trailing groups as fit inside maxMessages.
  // Always keep at least the latest user-anchored group so the active prompt is never dropped.
  const selectedGroups: T[][] = [];
  let count = 0;

  for (let i = groups.length - 1; i >= 0; i -= 1) {
    const group = groups[i]!;
    if (selectedGroups.length > 0 && count + group.length > maxMessages) {
      break;
    }
    selectedGroups.unshift(group);
    count += group.length;
  }

  const flattened = selectedGroups.flat();

  // Never start history with an orphan assistant or tool-result message
  while (flattened.length > 0 && flattened[0]?.role !== "user") {
    flattened.shift();
  }

  return flattened;
}

export function toUIMessages(rows: ReadonlyArray<PersistedMessageDto>): UIMessage[] {
  return rows.map((row) => ({
    id: row.id,
    role: row.role,
    parts: row.parts,
  }));
}

export function prepareHistoryForModel(
  messages: ReadonlyArray<UIMessage>,
  maxMessages: number,
): UIMessage[] {
  const sanitized = messages.map(sanitizeMessagePartsForModel);
  return trimMessagesInGroups(sanitized, maxMessages);
}

function toToolCallLogDto(row: ToolCallLogRow): ToolCallLogDto {
  return {
    id: row.id,
    conversationId: row.conversationId,
    messageId: row.messageId,
    stepIndex: row.stepIndex,
    toolName: row.toolName,
    arguments: row.arguments,
    result: row.result,
    status: row.status,
    durationMs: row.durationMs,
    createdAt: row.createdAt.toISOString(),
  };
}

export function createConversationService(
  repo: ConversationRepository = conversationRepository,
  now: () => Date = () => new Date(),
  logRepo: ToolCallLogRepository = toolCallLogRepository,
) {
  return {
    async create(userId: string, input: CreateConversationInput = {}): Promise<ConversationDto> {
      const parsed = createConversationSchema.parse(input);
      const created = await repo.create(userId, parsed.title ?? null, now());
      return toConversationDto(created);
    },

    async list(userId: string): Promise<ConversationDto[]> {
      const rows = await repo.list(userId);
      return rows.map(toConversationDto);
    },

    async getWithMessages(userId: string, id: string): Promise<ConversationDetailDto> {
      const validId = conversationIdSchema.parse(id);
      const found = await repo.findWithMessages(userId, validId);
      if (!found) {
        throw new NotFoundError("Conversation not found.");
      }
      return {
        conversation: toConversationDto(found.conversation),
        messages: found.messages.map(toMessageDto),
      };
    },

    async rename(
      userId: string,
      id: string,
      input: RenameConversationInput,
    ): Promise<ConversationDto> {
      const validId = conversationIdSchema.parse(id);
      const parsed = renameConversationSchema.parse(input);
      const updated = await repo.rename(userId, validId, parsed.title, now());
      if (!updated) {
        throw new NotFoundError("Conversation not found.");
      }
      return toConversationDto(updated);
    },

    async delete(userId: string, id: string): Promise<void> {
      const validId = conversationIdSchema.parse(id);
      const deleted = await repo.delete(userId, validId);
      if (!deleted) {
        throw new NotFoundError("Conversation not found.");
      }
    },

    async appendMessage(
      userId: string,
      conversationId: string,
      role: MessageRole,
      parts: UIMessage["parts"],
    ): Promise<PersistedMessageDto> {
      const validId = conversationIdSchema.parse(conversationId);
      const autoTitle = role === "user" ? extractAutoTitle(parts) : null;
      const inserted = await repo.appendMessage({
        userId,
        conversationId: validId,
        role,
        parts: parts as unknown as Array<Record<string, unknown>>,
        autoTitle,
        now: now(),
      });
      if (!inserted) {
        throw new NotFoundError("Conversation not found.");
      }
      return toMessageDto(inserted);
    },

    async ensureConversation(userId: string, conversationId?: string): Promise<ConversationDto> {
      if (!conversationId) {
        return this.create(userId);
      }
      const validId = conversationIdSchema.parse(conversationId);
      const existing = await repo.findById(userId, validId);
      if (!existing) {
        throw new NotFoundError("Conversation not found.");
      }
      return toConversationDto(existing);
    },

    async recordToolCallLogs(
      userId: string,
      conversationId: string,
      messageId: string | null,
      entries: ReadonlyArray<RecordToolCallLogInput>,
    ): Promise<ToolCallLogDto[]> {
      const validId = conversationIdSchema.parse(conversationId);
      if (entries.length === 0) {
        return [];
      }
      const existing = await repo.findById(userId, validId);
      if (!existing) {
        throw new NotFoundError("Conversation not found.");
      }

      const currentTime = now();
      const inserted = await logRepo.createMany(
        entries.map((entry) => ({
          userId,
          conversationId: validId,
          messageId,
          stepIndex: entry.stepIndex,
          toolName: entry.toolName,
          arguments: entry.arguments,
          result: entry.result,
          status: entry.status,
          durationMs: entry.durationMs,
          createdAt: currentTime,
        })),
      );

      return inserted.map(toToolCallLogDto);
    },

    async getTrace(userId: string, conversationId: string): Promise<ToolCallLogDto[]> {
      const validId = conversationIdSchema.parse(conversationId);
      const existing = await repo.findById(userId, validId);
      if (!existing) {
        throw new NotFoundError("Conversation not found.");
      }

      const rows = await logRepo.listByConversation(userId, validId);
      return rows.map(toToolCallLogDto);
    },
  };
}

export type ConversationService = ReturnType<typeof createConversationService>;

export const conversationService = createConversationService();
