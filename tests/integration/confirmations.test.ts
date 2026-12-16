import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { POST as cancelRoute } from "@/app/api/confirmations/[id]/cancel/route";
import { POST as confirmRoute } from "@/app/api/confirmations/[id]/confirm/route";
import { GET as traceRoute } from "@/app/api/conversations/[id]/trace/route";
import { closeDb, getDb } from "@/db/client";
import { conversations, pendingActions, tasks, toolCallLogs } from "@/db/schema";
import { V1_DEFAULT_USER_ID } from "@/lib/current-user";
import { confirmationService } from "@/services/confirmation.service";
import { conversationService } from "@/services/conversation.service";
import { taskService } from "@/services/task.service";

describe("Confirmations & Tool Call Logs Integration (FR-SAFE-001, 002, 007, 008, FR-TOOL-004)", () => {
  const createdTaskIds: string[] = [];
  const createdConvIds: string[] = [];
  const createdPendingIds: string[] = [];
  const otherUserId = `test-confirm-user-b-${crypto.randomUUID()}`;

  afterAll(async () => {
    const db = getDb();
    for (const id of createdPendingIds) {
      await db.delete(pendingActions).where(eq(pendingActions.id, id));
    }
    for (const id of createdConvIds) {
      await db.delete(toolCallLogs).where(eq(toolCallLogs.conversationId, id));
      await db.delete(conversations).where(eq(conversations.id, id));
    }
    for (const id of createdTaskIds) {
      await db.delete(tasks).where(eq(tasks.id, id));
    }
    await db.delete(tasks).where(eq(tasks.userId, otherUserId));
    await closeDb();
  });

  it(
    "enforces pending reuse, ownership isolation, single-use confirm, cancel, and expiry",
    async () => {
      const conv = await conversationService.create(V1_DEFAULT_USER_ID, { title: "Safety test" });
      createdConvIds.push(conv.id);

      const t1 = await taskService.create(V1_DEFAULT_USER_ID, { title: "Integration delete target" });
      createdTaskIds.push(t1.id);

      // 1. Request delete twice -> reuses pending action
      const r1 = await confirmationService.requestDeleteTask(V1_DEFAULT_USER_ID, t1.id, conv.id);
      createdPendingIds.push(r1.confirmation.id);
      const r2 = await confirmationService.requestDeleteTask(V1_DEFAULT_USER_ID, t1.id, conv.id);
      expect(r1.reused).toBe(false);
      expect(r2.reused).toBe(true);
      expect(r2.confirmation.id).toBe(r1.confirmation.id);

      // 2. Confirm via route handler deletes task, marks CONFIRMED, writes D-10 message, and blocks replay
      const confirmRes = await confirmRoute(
        new Request("http://localhost:3000/api/confirm", { method: "POST" }),
        { params: Promise.resolve({ id: r1.confirmation.id }) },
      );
      expect(confirmRes.status).toBe(200);
      const confirmBody = await confirmRes.json();
      expect(confirmBody.deletedTaskId).toBe(t1.id);

      const replayRes = await confirmRoute(
        new Request("http://localhost:3000/api/confirm", { method: "POST" }),
        { params: Promise.resolve({ id: r1.confirmation.id }) },
      );
      expect(replayRes.status).toBe(409);

      const detailAfterConfirm = await conversationService.getWithMessages(V1_DEFAULT_USER_ID, conv.id);
      expect(
        detailAfterConfirm.messages.some((m) => JSON.stringify(m.parts).includes("Confirmed:")),
      ).toBe(true);

      // 3. Cancel keeps task intact
      const t2 = await taskService.create(V1_DEFAULT_USER_ID, { title: "Keep target" });
      createdTaskIds.push(t2.id);
      const rc = await confirmationService.requestDeleteTask(V1_DEFAULT_USER_ID, t2.id, conv.id);
      createdPendingIds.push(rc.confirmation.id);

      const cancelRes = await cancelRoute(
        new Request("http://localhost:3000/api/cancel", { method: "POST" }),
        { params: Promise.resolve({ id: rc.confirmation.id }) },
      );
      expect(cancelRes.status).toBe(200);
      const stillExists = await taskService.getById(V1_DEFAULT_USER_ID, t2.id);
      expect(stillExists.title).toBe("Keep target");

      // 4. Ownership check: another user's pending action returns 404
      const otherTask = await taskService.create(otherUserId, { title: "Other user task" });
      const otherReq = await confirmationService.requestDeleteTask(otherUserId, otherTask.id);
      createdPendingIds.push(otherReq.confirmation.id);

      const crossConfirm = await confirmRoute(
        new Request("http://localhost:3000/api/confirm", { method: "POST" }),
        { params: Promise.resolve({ id: otherReq.confirmation.id }) },
      );
      expect(crossConfirm.status).toBe(404);

      // 5. Expiry in DB returns 409 CONFLICT
      const expReq = await confirmationService.requestDeleteTask(V1_DEFAULT_USER_ID, t2.id, conv.id);
      createdPendingIds.push(expReq.confirmation.id);
      await getDb()
        .update(pendingActions)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(pendingActions.id, expReq.confirmation.id));

      const expConfirm = await confirmRoute(
        new Request("http://localhost:3000/api/confirm", { method: "POST" }),
        { params: Promise.resolve({ id: expReq.confirmation.id }) },
      );
      expect(expConfirm.status).toBe(409);
    },
    15_000,
  );

  it(
    "persists tool_call_logs and serves ordered trace via GET /api/conversations/:id/trace",
    async () => {
      const conv = await conversationService.create(V1_DEFAULT_USER_ID, { title: "Trace test" });
      createdConvIds.push(conv.id);

      await conversationService.recordToolCallLogs(V1_DEFAULT_USER_ID, conv.id, null, [
        {
          stepIndex: 0,
          toolName: "deleteTask",
          arguments: { id: "00000000-0000-4000-8000-000000000123" },
          result: { ok: true, data: { status: "confirmation_required" } },
          status: "success",
          durationMs: 25,
        },
      ]);

      const traceRes = await traceRoute(
        new Request(`http://localhost:3000/api/conversations/${conv.id}/trace`),
        { params: Promise.resolve({ id: conv.id }) },
      );
      expect(traceRes.status).toBe(200);
      const traceBody = await traceRes.json();
      expect(traceBody.trace).toHaveLength(1);
      expect(traceBody.trace[0]?.toolName).toBe("deleteTask");
      expect(traceBody.trace[0]?.durationMs).toBe(25);
    },
    15_000,
  );
});
