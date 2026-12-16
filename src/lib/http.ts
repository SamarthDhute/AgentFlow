import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError, ValidationError } from "./errors";
import { logger } from "./logger";

export interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface RouteContext {
  requestId: string;
}

function formatZodIssues(error: ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "root",
    message: issue.message,
  }));
}

export function mapErrorToResponse(
  error: unknown,
  requestId: string,
): NextResponse<ErrorResponseBody> {
  if (error instanceof ZodError) {
    const validationError = new ValidationError("Validation failed.", formatZodIssues(error));
    return NextResponse.json(
      {
        error: {
          code: validationError.code,
          message: validationError.message,
          details: validationError.details,
        },
      },
      {
        status: validationError.statusCode,
        headers: { "x-request-id": requestId },
      },
    );
  }

  if (error instanceof AppError) {
    const body: ErrorResponseBody = {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    };
    return NextResponse.json(body, {
      status: error.statusCode,
      headers: { "x-request-id": requestId },
    });
  }

  logger.error("Unhandled route error", { requestId, error });

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL",
        message: "An unexpected error occurred.",
      },
    },
    {
      status: 500,
      headers: { "x-request-id": requestId },
    },
  );
}

export async function parseJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON.");
  }
}

export function handleRoute<TArgs extends unknown[]>(
  handler: (request: Request, ctx: RouteContext, ...args: TArgs) => Promise<Response>,
) {
  return async (request: Request, ...args: TArgs): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    const pathname = new URL(request.url).pathname;

    try {
      const response = await handler(request, { requestId }, ...args);
      response.headers.set("x-request-id", requestId);
      logger.info("HTTP request completed", {
        requestId,
        method: request.method,
        path: pathname,
        status: response.status,
        durationMs: Date.now() - startedAt,
      });
      return response;
    } catch (error) {
      const mapped = mapErrorToResponse(error, requestId);
      logger.warn("HTTP request failed", {
        requestId,
        method: request.method,
        path: pathname,
        status: mapped.status,
        durationMs: Date.now() - startedAt,
      });
      return mapped;
    }
  };
}
