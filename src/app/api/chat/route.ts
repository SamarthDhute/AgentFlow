import { FRIENDLY_AI_ERROR_MESSAGE, runChatAgent } from "@/agent/run-agent";
import { getCurrentUserId } from "@/lib/current-user";
import { AppError, ModelUnavailableError } from "@/lib/errors";
import { handleRoute, parseJsonBody } from "@/lib/http";
import { logger } from "@/lib/logger";
import { chatRequestSchema } from "@/validation/chat.schema";

export const maxDuration = 30;

export const POST = handleRoute(async (request, ctx) => {
  // Keep user resolution at route boundary from Phase 2 onward (FR-AGENT-007)
  getCurrentUserId();

  const rawBody = await parseJsonBody(request);
  const parsed = chatRequestSchema.parse(rawBody);

  try {
    const result = await runChatAgent({
      messages: parsed.messages,
      requestId: ctx.requestId,
      abortSignal: request.signal,
    });

    return result.toUIMessageStreamResponse({
      onError: (error) => {
        logger.error("Chat stream error", {
          requestId: ctx.requestId,
          error,
        });
        return FRIENDLY_AI_ERROR_MESSAGE;
      },
    });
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

