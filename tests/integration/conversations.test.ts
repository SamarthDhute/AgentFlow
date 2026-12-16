import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  DELETE as deleteConvRoute,
  GET as getConvRoute,
  PATCH as patchConvRoute,
} from "@/app/api/conversations/[id]/route";
import { GET as listConvsRoute, POST as createConvRoute } from "@/app/api/conversations/route";
import { closeDb, getDb } from "@/db/client";
import { conversations, messages } from "@/db/schema";
import { V1_DEFAULT_USER_ID } from "@/lib/current-user";
import { NotFoundError } from "@/lib/errors";
import { conversationRepository } from "@/repositories/conversation.repository";
import { createConversationService } from "@/services/conversation.service";

describe("Conversations repository and API integration (FR-CONV-001..007)", () => {
  const createdConvIds: string[] = [];
  const otherUserId = `test-conv-user-b-${crypto.randomUUID()}`;

  afterAll(async () => {
    const db = getDb();
    for (const id of createdConvIds) {
      await db.delete(conversations).where(eq(conversations.id, id));
    }
    await db.delete(conversations).where(eq(conversations.userId, otherUserId));
    await closeDb();
  });

  it("creates, lists newest-first, persists messages, renames, and cascade-deletes conversations", async () => {
    const c1Res = await createConvRoute(
      new Request("http://localhost:3000/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "First chat" }),
      }),
    );
    expect(c1Res.status).toBe(201);
    const c1 = await c1Res.json();
    createdConvIds.push(c1.id);

    const c2Res = await createConvRoute(
      new Request("http://localhost:3000/api/conversations", {
        method: "POST",
      }),
    );
    expect(c2Res.status).toBe(201);
    const c2 = await c2Res.json();
    createdConvIds.push(c2.id);

    const service = createConversationService(conversationRepository);
    await service.appendMessage(V1_DEFAULT_USER_ID, c1.id, "user", [
      { type: "text", text: "add task test" },
    ]);
    await service.appendMessage(V1_DEFAULT_USER_ID, c1.id, "assistant", [
      {
        type: "tool-createTask",
        toolCallId: "tc-int-1",
        state: "output-available",
        input: { title: "test" },
        output: { ok: true, data: { title: "test" } },
      } as never,
      { type: "text", text: "Done!" },
    ]);

    const listRes = await listConvsRoute(new Request("http://localhost:3000/api/conversations"));
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    const ids = listBody.conversations.map((c: { id: string }) => c.id);
    expect(ids).toContain(c1.id);
    expect(ids).toContain(c2.id);
    expect(ids.indexOf(c1.id)).toBeLessThan(ids.indexOf(c2.id));

    // Reload conversation with persisted messages (FR-CONV-003)
    const detailRes = await getConvRoute(
      new Request(`http://localhost:3000/api/conversations/${c1.id}`),
      { params: Promise.resolve({ id: c1.id }) },
    );
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.messages).toHaveLength(2);
    expect(detail.messages[1].parts[0].toolCallId).toBe("tc-int-1");

    // Rename
    const patchRes = await patchConvRoute(
      new Request(`http://localhost:3000/api/conversations/${c1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Renamed chat" }),
      }),
      { params: Promise.resolve({ id: c1.id }) },
    );
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).title).toBe("Renamed chat");

    // Delete cascades to messages (FR-CONV-007)
    const delRes = await deleteConvRoute(
      new Request(`http://localhost:3000/api/conversations/${c1.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: c1.id }) },
    );
    expect(delRes.status).toBe(204);

    const db = getDb();
    const orphanMessages = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, c1.id));
    expect(orphanMessages).toHaveLength(0);
  });

  it("rejects foreign conversationId with NOT_FOUND (FR-CONV-005)", async () => {
    const service = createConversationService(conversationRepository);
    const foreign = await service.create(otherUserId, { title: "Private B" });
    createdConvIds.push(foreign.id);

    await expect(service.getWithMessages(V1_DEFAULT_USER_ID, foreign.id)).rejects.toThrow(
      NotFoundError,
    );

    const routeRes = await getConvRoute(
      new Request(`http://localhost:3000/api/conversations/${foreign.id}`),
      { params: Promise.resolve({ id: foreign.id }) },
    );
    expect(routeRes.status).toBe(404);
  });
});
