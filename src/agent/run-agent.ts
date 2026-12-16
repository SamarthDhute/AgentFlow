import { convertToModelMessages, streamText, type LanguageModel, type UIMessage } from "ai";
import { getAppTimezone } from "@/lib/dates";
import { getEnv, type AppEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { createAgentModel } from "./model";
import { buildSystemPrompt } from "./prompts";

const DEFAULT_TIMEOUT_MS = 30_000;
export const FRIENDLY_AI_ERROR_MESSAGE =
  "AI assistant is currently unavailable. Please try again. Manual task management still works.";

export interface RunChatAgentOptions {
  messages: UIMessage[];
  requestId?: string;
  modelOverride?: LanguageModel;
  envOverride?: AppEnv;
  abortSignal?: AbortSignal;
  now?: Date;
  timeoutMs?: number;
  maxRetries?: number;
}

export function trimChatHistory(messages: UIMessage[], maxMessages: number): UIMessage[] {
  if (maxMessages <= 0 || messages.length <= maxMessages) {
    return messages;
  }
  return messages.slice(-maxMessages);
}

export async function runChatAgent(options: RunChatAgentOptions) {
  const env = options.envOverride ?? getEnv();
  const model = options.modelOverride ?? createAgentModel(env);
  const now = options.now ?? new Date();
  const timezone = env.APP_TIMEZONE || getAppTimezone();

  const trimmedMessages = trimChatHistory(options.messages, env.MAX_HISTORY_MESSAGES);
  const modelMessages = await convertToModelMessages(trimmedMessages);

  const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const combinedSignal = options.abortSignal
    ? AbortSignal.any([options.abortSignal, timeoutSignal])
    : timeoutSignal;

  return streamText({
    model,
    instructions: buildSystemPrompt({ now, timezone }),
    messages: modelMessages,
    maxOutputTokens: env.MAX_OUTPUT_TOKENS,
    maxRetries: options.maxRetries,
    abortSignal: combinedSignal,
    onError: ({ error }) => {
      logger.error("LLM streaming error", {
        requestId: options.requestId,
        error,
      });
    },
    onFinish: ({ usage, finishReason }) => {
      logger.info("LLM response finished", {
        requestId: options.requestId,
        finishReason,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        totalTokens: usage.totalTokens,
      });
    },
  });
}

