import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import type { ConversationRow, MessageRow } from "@/db/schema";
import { NotFoundError } from "@/lib/errors";
import type {
  AppendMessageRecord,
  ConversationRepository,
  ConversationWithMessages,
} from "@/repositories/conversation.repository";
import {
  createConversationService,
  prepareHistoryForModel,
  trimMessagesInGroups,
} from "@/services/conversation.service";

function createInMemoryConvRepo(): {
  repo: ConversationRepository;
  conversations: ConversationRow[];
  messages: MessageRow[];
} {
  const conversations: ConversationRow[] = [];
  const messages: MessageRow[] = [];

  const repo: ConversationRepository = {
    async create(userId, title = null, now = new Date()) {
      const row: ConversationRow = {
        id: crypto.randomUUID(),
        userId,
        title,
        createdAt: now,
        updatedAt: now,
      };
      conversations.push(row);
      return row;
    },
    async list(userId) {
      return conversations
        .filter((c) => c.userId === userId)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    },
    async findById(userId, id) {
      return conversations.find((c) => c.id === id && c.userId === userId) ?? null;
    },
    async findWithMessages(userId, id): Promise<ConversationWithMessages | null> {
      const conv = conversations.find((c) => c.id === id && c.userId === userId);
      if (!conv) return null;
      return {
        conversation: conv,
        messages: messages.filter((m) => m.conversationId === id),
      };
    },
    async rename(userId, id, title, now) {
      const conv = conversations.find((c) => c.id === id && c.userId === userId);
      if (!conv) return null;
      conv.title = title;
      conv.updatedAt = now;
      return conv;
    },
    async delete(userId, id) {
      const idx = conversations.findIndex((c) => c.id === id && c.userId === userId);
      if (idx === -1) return false;
      conversations.splice(idx, 1);
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i]?.conversationId === id) {
          messages.splice(i, 1);
        }
      }
      return true;
    },
    async appendMessage(record: AppendMessageRecord) {
      const conv = conversations.find(
        (c) => c.id === record.conversationId && c.userId === record.userId,
      );
      if (!conv) return null;
      const msg: MessageRow = {
        id: crypto.randomUUID(),
        conversationId: record.conversationId,
        role: record.role,
        parts: record.parts,
        createdAt: record.now,
      };
      messages.push(msg);
      conv.updatedAt = record.now;
      if (!conv.title && record.role === "user" && record.autoTitle) {
        conv.title = record.autoTitle;
      }
      return msg;
    },
  };

  return { repo, conversations, messages };
}

describe("ConversationService & group trimming (FR-CONV-001..008)", () => {
  it("supports create, auto-title, newest-first ordering, rename, isolation, and cascade delete", async () => {
    const { repo, messages } = createInMemoryConvRepo();
    let clock = new Date("2026-12-16T10:00:00.000Z");
    const service = createConversationService(repo, () => clock);

    const c1 = await service.create("user-a");
    clock = new Date("2026-12-16T10:01:00.000Z");
    const c2 = await service.create("user-a", { title: "Second chat" });

    // Append message to c1 at 10:02 -> c1 moves to top
    clock = new Date("2026-12-16T10:02:00.000Z");
    await service.appendMessage("user-a", c1.id, "user", [{ type: "text", text: "add task call mom" }]);

    const list = await service.list("user-a");
    expect(list.map((c) => c.id)).toEqual([c1.id, c2.id]);
    expect(list[0]?.title).toBe("add task call mom");

    // Foreign user rejected with NOT_FOUND (FR-CONV-005)
    await expect(service.getWithMessages("user-b", c1.id)).rejects.toThrow(NotFoundError);
    await expect(service.rename("user-b", c1.id, { title: "Hijack" })).rejects.toThrow(NotFoundError);
    await expect(service.delete("user-b", c1.id)).rejects.toThrow(NotFoundError);

    // Rename and cascade delete
    const renamed = await service.rename("user-a", c1.id, { title: "Mom reminders" });
    expect(renamed.title).toBe("Mom reminders");

    await service.delete("user-a", c1.id);
    expect(messages).toHaveLength(0);
    await expect(service.getWithMessages("user-a", c1.id)).rejects.toThrow(NotFoundError);
  });

  it("trims history in whole message groups without starting on an orphan assistant/tool result (FR-CONV-008)", () => {
    const history: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "old user 1" }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-createTask",
            toolCallId: "tc-1",
            state: "output-available",
            input: { title: "Call mom" },
            output: { ok: true, data: { id: "t1" } },
          } as unknown as UIMessage["parts"][number],
        ],
      },
      { id: "u2", role: "user", parts: [{ type: "text", text: "make it high priority" }] },
      {
        id: "a2",
        role: "assistant",
        parts: [{ type: "text", text: "Updated to HIGH." }],
      },
      { id: "u3", role: "user", parts: [{ type: "text", text: "show pending" }] },
    ];

    // Cut of 4 falls inside the [u1, a1] group -> must drop the whole [u1, a1] group and keep [u2, a2, u3]
    const trimmed4 = trimMessagesInGroups(history, 4);
    expect(trimmed4.map((m) => m.id)).toEqual(["u2", "a2", "u3"]);
    expect(trimmed4[0]?.role).toBe("user");

    // Cut of 2 falls inside [u2, a2] -> drops [u2, a2], keeps [u3]
    const trimmed2 = trimMessagesInGroups(history, 2);
    expect(trimmed2.map((m) => m.id)).toEqual(["u3"]);
  });

  it("sanitizes incomplete tool calls from interrupted messages before sending to model", () => {
    const history: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "add task" }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-createTask",
            toolCallId: "tc-ok",
            state: "output-available",
            input: { title: "Saved" },
            output: { ok: true, data: { title: "Saved" } },
          } as unknown as UIMessage["parts"][number],
          {
            type: "tool-getAllTasks",
            toolCallId: "tc-pending",
            state: "input-available",
            input: {},
          } as unknown as UIMessage["parts"][number],
        ],
      },
      { id: "u2", role: "user", parts: [{ type: "text", text: "next" }] },
    ];

    const prepared = prepareHistoryForModel(history, 10);
    expect(prepared[1]?.parts).toHaveLength(1);
    expect((prepared[1]?.parts[0] as { toolCallId?: string }).toolCallId).toBe("tc-ok");
  });
});
