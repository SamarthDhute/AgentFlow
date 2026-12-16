import { ZodError } from "zod";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";

export interface ToolSuccess<T> {
  ok: true;
  data: T;
}

export interface ToolFailure {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ToolResult<T> = ToolSuccess<T> | ToolFailure;

export function ok<T>(data: T): ToolSuccess<T> {
  return { ok: true, data };
}

export function fail(code: string, message: string, details?: unknown): ToolFailure {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

export function toToolError(error: unknown): ToolFailure {
  if (error instanceof AppError) {
    return fail(error.code, error.message, error.details);
  }

  if (error instanceof ZodError) {
    return fail(
      "VALIDATION_ERROR",
      "Invalid tool arguments.",
      error.issues.map((issue) => ({
        path: issue.path.join(".") || "root",
        message: issue.message,
      })),
    );
  }

  logger.error("Unexpected tool execution error", { error });
  return fail("INTERNAL", "An unexpected error occurred while processing the task operation.");
}
