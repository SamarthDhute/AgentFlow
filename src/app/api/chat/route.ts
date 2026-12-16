import type { UIMessage } from "ai";
import { NextResponse } from "next/server";
import { getAiAvailability, resolveModelConfig } from "@/agent/model";
import {
  createAgentUIMessageResponse,
  FRIENDLY_AI_ERROR_MESSAGE,
  runChatAgent,
} from "@/agent/run-agent";
import { getCurrentUserId } from "@/lib/current-user";
import { AppError, ModelUnavailableError, ValidationError } from "@/lib/errors";
import { handleRoute, parseJsonBody } from "@/lib/http";
import { logger } from "@/lib/logger";
import { conversationService, toUIMessages } from "@/services/conversation.service";
import { chatRequestSchema } from "@/validation/chat.schema";

export const maxDuration = 60;

export const GET = handleRoute(async () => {
  return NextResponse.json(getAiAvailability(), { status: 200 });
});

export const POST = handleRoute(async (request, ctx) => {
  const userId = getCurrentUserId();

  const rawBody = await parseJsonBody(request);
  const parsed = chatRequestSchema.parse(rawBody);

  // Fail fast with 503 MODEL_UNAVAILABLE before creating/mutating conversation rows
  resolveModelConfig();

  const incomingMessage: UIMessage | undefined =
    parsed.message ?? parsed.messages?.[parsed.messages.length - 1];

  if (!incomingMessage || incomingMessage.role !== "user") {
    throw new ValidationError("Latest message must be a user message.");
  }

  const conversation = await conversationService.ensureConversation(userId, parsed.conversationId);
  await conversationService.appendMessage(userId, conversation.id, "user", incomingMessage.parts);

  const detail = await conversationService.getWithMessages(userId, conversation.id);
  const persistedMessages = toUIMessages(detail.messages);

  try {
    const { result, maxSteps, timeoutSignal, toolLogs } = await runChatAgent({
      userId,
      conversationId: conversation.id,
      messages: persistedMessages,
      requestId: ctx.requestId,
      abortSignal: request.signal,
    });

    return createAgentUIMessageResponse(result, maxSteps, ctx.requestId, {
      conversationId: conversation.id,
      originalMessages: persistedMessages,
      timeoutSignal,
      clientAbortSignal: request.signal,
      toolLogs,
      onAssistantFinish: async (responseMessage, meta) => {
        let savedMessageId: string | null = null;
        if (responseMessage.parts.length > 0) {
          const saved = await conversationService.appendMessage(
            userId,
            conversation.id,
            "assistant",
            responseMessage.parts,
          );
          savedMessageId = saved.id;
        }
        if (meta.toolLogs.length > 0) {
          await conversationService.recordToolCallLogs(
            userId,
            conversation.id,
            savedMessageId,
            meta.toolLogs,
          );
        }
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    logger.error("Chat agent invocation failed", {
      requestId: ctx.requestId,
      conversationId: conversation.id,
      error,
    });
    throw new ModelUnavailableError(FRIENDLY_AI_ERROR_MESSAGE);
  }
});
