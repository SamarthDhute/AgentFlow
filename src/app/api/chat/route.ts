import { NextResponse } from "next/server";
import { getAiAvailability } from "@/agent/model";
import {
  createAgentUIMessageResponse,
  FRIENDLY_AI_ERROR_MESSAGE,
  runChatAgent,
} from "@/agent/run-agent";
import { getCurrentUserId } from "@/lib/current-user";
import { AppError, ModelUnavailableError } from "@/lib/errors";
import { handleRoute, parseJsonBody } from "@/lib/http";
import { logger } from "@/lib/logger";
import { chatRequestSchema } from "@/validation/chat.schema";

export const maxDuration = 30;

export const GET = handleRoute(async () => {
  return NextResponse.json(getAiAvailability(), { status: 200 });
});

export const POST = handleRoute(async (request, ctx) => {
  const userId = getCurrentUserId();

  const rawBody = await parseJsonBody(request);
  const parsed = chatRequestSchema.parse(rawBody);

  try {
    const { result, maxSteps } = await runChatAgent({
      userId,
      conversationId: parsed.conversationId,
      messages: parsed.messages,
      requestId: ctx.requestId,
      abortSignal: request.signal,
    });

    return createAgentUIMessageResponse(result, maxSteps, ctx.requestId);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    logger.error("Chat agent invocation failed", {
      requestId: ctx.requestId,
      error,
    });
    throw new ModelUnavailableError(FRIENDLY_AI_ERROR_MESSAGE);
  }
});
