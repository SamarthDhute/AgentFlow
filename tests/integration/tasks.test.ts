import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { DELETE as deleteTaskRoute, GET as getTaskRoute, PATCH as patchTaskRoute } from "@/app/api/tasks/[id]/route";
import { POST as completeTaskRoute } from "@/app/api/tasks/[id]/complete/route";
import { GET as listTasksRoute, POST as createTaskRoute } from "@/app/api/tasks/route";
import { closeDb, getDb } from "@/db/client";
import { tasks } from "@/db/schema";
import { V1_DEFAULT_USER_ID } from "@/lib/current-user";
import { NotFoundError } from "@/lib/errors";
import { taskRepository } from "@/repositories/task.repository";
import { createTaskService } from "@/services/task.service";

describe("Tasks repository and REST API integration (FR-TASK-001 to FR-TASK-013)", () => {
  const createdIds: string[] = [];
  const otherUserId = `test-user-b-${crypto.randomUUID()}`;

  async function cleanupTestRows() {
    const db = getDb();
    for (const id of createdIds) {
      await db.delete(tasks).where(eq(tasks.id, id));
    }
    await db.delete(tasks).where(eq(tasks.userId, otherUserId));
    createdIds.length = 0;
  }

  beforeAll(async () => {
    // Ensure connection works cleanly before suite
    getDb();
  });

  afterAll(async () => {
    await cleanupTestRows();
    await closeDb();
  });

  it("supports full REST CRUD lifecycle, 11:59 PM date-only rule, and repeatable complete", async () => {
    // FR-TASK-001 + FR-TASK-012: create with date-only dueDate
    const createRes = await createTaskRoute(
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Integration test task",
          description: "Verify Postgres roundtrip",
          dueDate: "2026-12-20",
          priority: "HIGH",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    createdIds.push(created.id);

    expect(created.title).toBe("Integration test task");
    expect(created.completed).toBe(false);
    expect(created.priority).toBe("HIGH");
    expect(created.dueDate).toBe("2026-12-20T18:29:00.000Z"); // 11:59 PM Asia/Kolkata

    // FR-TASK-011: duplicate create within 60s returns existing id
    const dupRes = await createTaskRoute(
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "  Integration test task  ",
          dueDate: "2026-12-20",
        }),
      }),
    );
    expect(dupRes.status).toBe(201);
    const dup = await dupRes.json();
    expect(dup.id).toBe(created.id);

    // FR-TASK-002: list with filters and q search
    const listRes = await listTasksRoute(
      new Request("http://localhost:3000/api/tasks?status=pending&priority=HIGH&q=Postgres"),
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.tasks.some((t: { id: string }) => t.id === created.id)).toBe(true);

    // FR-TASK-003: GET by id
    const getRes = await getTaskRoute(new Request(`http://localhost:3000/api/tasks/${created.id}`), {
      params: Promise.resolve({ id: created.id }),
    });
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).id).toBe(created.id);

    // FR-TASK-004: PATCH partial update and empty body 400
    const emptyPatchRes = await patchTaskRoute(
      new Request(`http://localhost:3000/api/tasks/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(emptyPatchRes.status).toBe(400);

    const patchRes = await patchTaskRoute(
      new Request(`http://localhost:3000/api/tasks/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Updated integration task", dueDate: null }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.title).toBe("Updated integration task");
    expect(patched.dueDate).toBeNull();

    // FR-TASK-006: complete and repeat complete
    const complete1 = await completeTaskRoute(
      new Request(`http://localhost:3000/api/tasks/${created.id}/complete`, { method: "POST" }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(complete1.status).toBe(200);
    expect((await complete1.json()).completed).toBe(true);

    const complete2 = await completeTaskRoute(
      new Request(`http://localhost:3000/api/tasks/${created.id}/complete`, { method: "POST" }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(complete2.status).toBe(200);
    expect((await complete2.json()).completed).toBe(true);

    // FR-TASK-005: delete returns 204 and subsequent GET returns 404
    const deleteRes = await deleteTaskRoute(
      new Request(`http://localhost:3000/api/tasks/${created.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(deleteRes.status).toBe(204);

    const missingRes = await getTaskRoute(
      new Request(`http://localhost:3000/api/tasks/${created.id}`),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(missingRes.status).toBe(404);
  });

  it("returns 400 VALIDATION_ERROR on invalid payloads and malformed JSON (FR-TASK-008, FR-TASK-009)", async () => {
    const badJsonRes = await createTaskRoute(
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{invalid",
      }),
    );
    expect(badJsonRes.status).toBe(400);
    expect((await badJsonRes.json()).error.code).toBe("VALIDATION_ERROR");

    const badFieldsRes = await createTaskRoute(
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "" }),
      }),
    );
    expect(badFieldsRes.status).toBe(400);
    const body = await badFieldsRes.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(body.error.details)).toBe(true);
  });

  it("isolates tasks between two distinct user_ids in Postgres (FR-TASK-010)", async () => {
    const service = createTaskService(taskRepository);
    const taskForB = await service.create(otherUserId, { title: "User B secret task" });
    createdIds.push(taskForB.id);

    const listForDefault = await service.list(V1_DEFAULT_USER_ID);
    expect(listForDefault.some((t) => t.id === taskForB.id)).toBe(false);

    await expect(service.getById(V1_DEFAULT_USER_ID, taskForB.id)).rejects.toThrow(NotFoundError);
    await expect(service.delete(V1_DEFAULT_USER_ID, taskForB.id)).rejects.toThrow(NotFoundError);
  });
});
