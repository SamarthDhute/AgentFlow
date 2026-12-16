import { describe, expect, it } from "vitest";
import { z } from "zod";
import { NotFoundError } from "@/lib/errors";
import { handleRoute, mapErrorToResponse } from "@/lib/http";

describe("http error mapping (FR-TASK-009, FR-SAFE-005)", () => {
  it("maps AppError subclasses to standard error JSON", async () => {
    const res = mapErrorToResponse(new NotFoundError("Task missing"), "req-1");
    expect(res.status).toBe(404);
    expect(res.headers.get("x-request-id")).toBe("req-1");
    expect(await res.json()).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Task missing",
      },
    });
  });

  it("maps ZodError to 400 VALIDATION_ERROR with field details", async () => {
    const schema = z.object({ title: z.string().min(1) });
    const parsed = schema.safeParse({ title: "" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const res = mapErrorToResponse(parsed.error, "req-2");
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.details).toEqual([
        expect.objectContaining({ path: "title" }),
      ]);
    }
  });

  it("hides internal error messages and stack traces on unknown errors", async () => {
    const handler = handleRoute(async () => {
      throw new Error("SECRET_DB_PASSWORD_LEAK");
    });
    const res = await handler(new Request("http://localhost/api/test"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toEqual({
      error: {
        code: "INTERNAL",
        message: "An unexpected error occurred.",
      },
    });
    expect(JSON.stringify(body)).not.toContain("SECRET_DB_PASSWORD_LEAK");
  });
});
