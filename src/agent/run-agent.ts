import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type LanguageModel,
  type StepResult,
  type UIMessage,
} from "ai";
import { getAppTimezone } from "@/lib/dates";
import { getEnv, type AppEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { ConfirmationService } from "@/services/confirmation.service";
import {
  prepareHistoryForModel,
  type RecordToolCallLogInput,
} from "@/services/conversation.service";
import type { TaskService } from "@/services/task.service";
import type { AgentContext } from "./context";
import { createAgentModel } from "./model";
import { buildSystemPrompt } from "./prompts";
import { buildTaskTools, type TaskToolSet } from "./tools";

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RETRIES = 1;
export const FRIENDLY_AI_ERROR_MESSAGE =
  "AI assistant is currently unavailable. Please try again. Manual task management still works.";
export const FRIENDLY_TIMEOUT_ERROR_MESSAGE =
  "The AI assistant took too long to respond. Please click Retry or try again in a moment.";

export interface RunChatAgentOptions {
  userId: string;
  conversationId?: string;
  messages: UIMessage[];
  requestId?: string;
  modelOverride?: LanguageModel;
  envOverride?: AppEnv;
  serviceOverride?: TaskService;
  confirmationServiceOverride?: ConfirmationService;
  abortSignal?: AbortSignal;
  now?: Date;
  timeoutMs?: number;
  maxRetries?: number;
  onStepFinish?: (step: StepResult<TaskToolSet>) => Promise<void> | void;
}

export interface AgentResponseStreamOptions {
  conversationId?: string;
  originalMessages?: UIMessage[];
  timeoutSignal?: AbortSignal;
  clientAbortSignal?: AbortSignal;
  toolLogs?: ReadonlyArray<RecordToolCallLogInput>;
  onAssistantFinish?: (
    responseMessage: UIMessage,
    meta: { isAborted: boolean; toolLogs: ReadonlyArray<RecordToolCallLogInput> },
  ) => Promise<void> | void;
}

export function trimChatHistory(messages: UIMessage[], maxMessages: number): UIMessage[] {
  return prepareHistoryForModel(messages, maxMessages);
}

export function formatStepLimitMessage(
  steps: ReadonlyArray<StepResult<TaskToolSet>>,
  maxSteps: number,
): string {
  const completedActions: string[] = [];

  for (const step of steps) {
    for (const toolResult of step.toolResults) {
      const output = toolResult.output as { ok?: boolean } | undefined;
      if (output && output.ok === true) {
        completedActions.push(toolResult.toolName);
      }
    }
  }

  if (completedActions.length === 0) {
    return `I stopped after reaching the maximum step limit (${maxSteps} steps). No task changes were completed.`;
  }

  return `I stopped after reaching the maximum step limit (${maxSteps} steps). Completed tool calls so far: ${completedActions.join(", ")}.`;
}

export async function runChatAgent(options: RunChatAgentOptions) {
  const env = options.envOverride ?? getEnv();
  const model = options.modelOverride ?? createAgentModel(env);
  const now = options.now ?? new Date();
  const timezone = env.APP_TIMEZONE || getAppTimezone();
  const maxSteps = env.MAX_AGENT_STEPS;

  const ctx: AgentContext = {
    userId: options.userId,
    conversationId: options.conversationId,
    now,
    timezone,
  };

  const tools = buildTaskTools(
    ctx,
    options.serviceOverride,
    options.confirmationServiceOverride,
  );
  const toolLogs: RecordToolCallLogInput[] = [];
  let currentStepIndex = 0;

  const trimmedMessages = trimChatHistory(options.messages, env.MAX_HISTORY_MESSAGES);
  const modelMessages = await convertToModelMessages(trimmedMessages);

  logger.info("Starting LLM run", {
    requestId: options.requestId,
    conversationId: options.conversationId,
    maxSteps,
    maxHistoryMessages: env.MAX_HISTORY_MESSAGES,
    maxOutputTokens: env.MAX_OUTPUT_TOKENS,
    historyMessageCount: trimmedMessages.length,
  });

  const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const combinedSignal = options.abortSignal
    ? AbortSignal.any([options.abortSignal, timeoutSignal])
    : timeoutSignal;

  const result = streamText({
    model,
    instructions: buildSystemPrompt({ now, timezone }),
    messages: modelMessages,
    tools,
    stopWhen: isStepCount(maxSteps),
    maxOutputTokens: env.MAX_OUTPUT_TOKENS,
    maxRetries: options.maxRetries ?? DEFAULT_MAX_RETRIES,
    abortSignal: combinedSignal,
    onToolExecutionEnd: (event) => {
      const argsObj =
        event.toolCall.input && typeof event.toolCall.input === "object"
          ? (event.toolCall.input as Record<string, unknown>)
          : {};
      const rawOutput =
        event.toolOutput.type === "tool-error"
          ? { ok: false, error: { code: "TOOL_ERROR", message: String(event.toolOutput.error) } }
          : event.toolOutput.output && typeof event.toolOutput.output === "object"
            ? (event.toolOutput.output as Record<string, unknown>)
            : { value: event.toolOutput.output };
      const status: "success" | "error" =
        event.toolOutput.type === "tool-error" || rawOutput.ok === false ? "error" : "success";

      toolLogs.push({
        stepIndex: currentStepIndex,
        toolName: event.toolCall.toolName,
        arguments: argsObj,
        result: rawOutput,
        status,
        durationMs: Math.max(0, Math.round(event.toolExecutionMs)),
      });
    },
    onStepFinish: async (step) => {
      currentStepIndex += 1;
      if (options.onStepFinish) {
        await options.onStepFinish(step);
      }
    },
    onError: ({ error }) => {
      logger.error("LLM streaming error", {
        requestId: options.requestId,
        error,
      });
    },
    onFinish: ({ usage, finishReason, steps }) => {
      logger.info("LLM response finished", {
        requestId: options.requestId,
        conversationId: options.conversationId,
        finishReason,
        steps: steps.length,
        maxSteps,
        maxOutputTokens: env.MAX_OUTPUT_TOKENS,
        maxHistoryMessages: env.MAX_HISTORY_MESSAGES,
        toolCallCount: toolLogs.length,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        totalTokens: usage.totalTokens,
      });
    },
  });

  return {
    result,
    maxSteps,
    timeoutSignal,
    toolLogs,
  };
}

export function createAgentUIMessageResponse(
  result: Awaited<ReturnType<typeof runChatAgent>>["result"],
  maxSteps: number,
  requestId?: string,
  streamOptions: AgentResponseStreamOptions = {},
): Response {
  const stream = createUIMessageStream({
    originalMessages: streamOptions.originalMessages,
    async execute({ writer }) {
      let emittedStreamError = false;

      writer.merge(
        toUIMessageStream({
          stream: result.stream,
          sendStart: true,
          sendFinish: false,
          onError: (error) => {
            emittedStreamError = true;
            logger.error("Chat stream error", { requestId, error });
            return FRIENDLY_AI_ERROR_MESSAGE;
          },
        }),
      );

      try {
        const stoppedBy = await result.stoppedBy;
        if (stoppedBy === "stop-condition") {
          const steps = await result.steps;
          const notice = formatStepLimitMessage(steps, maxSteps);
          const partId = `step-limit-${crypto.randomUUID()}`;
          writer.write({ type: "text-start", id: partId });
          writer.write({ type: "text-delta", id: partId, delta: `\n\n${notice}` });
          writer.write({ type: "text-end", id: partId });
        }
      } catch {
        // Check below whether a server timeout caused the abort
      }

      if (
        !emittedStreamError &&
        streamOptions.timeoutSignal?.aborted &&
        !streamOptions.clientAbortSignal?.aborted
      ) {
        logger.warn("LLM request timed out", {
          requestId,
          conversationId: streamOptions.conversationId,
        });
        writer.write({ type: "error", errorText: FRIENDLY_TIMEOUT_ERROR_MESSAGE });
      }

      let messageMetadata: Record<string, unknown> | undefined;
      try {
        const [usage, steps] = await Promise.all([result.totalUsage, result.steps]);
        messageMetadata = {
          stepsCount: steps.length,
          usage: {
            inputTokens: usage.inputTokens ?? null,
            outputTokens: usage.outputTokens ?? null,
            totalTokens: usage.totalTokens ?? null,
          },
        };
      } catch {
        // Usage may be unavailable when stream fails or aborts early
      }

      writer.write({
        type: "finish",
        ...(messageMetadata ? { messageMetadata } : {}),
      });
    },
    onError: (error) => {
      logger.error("UI message stream error", { requestId, error });
      return FRIENDLY_AI_ERROR_MESSAGE;
    },
    onEnd: async ({ responseMessage, isAborted, isCancelled }) => {
      if (!streamOptions.onAssistantFinish) return;
      const toolLogs = streamOptions.toolLogs ?? [];
      if (responseMessage.parts.length === 0 && toolLogs.length === 0) return;

      try {
        await streamOptions.onAssistantFinish(responseMessage, {
          isAborted: Boolean(isAborted || isCancelled),
          toolLogs,
        });
      } catch (error) {
        logger.error("Failed to persist assistant message", {
          requestId,
          conversationId: streamOptions.conversationId,
          error,
        });
      }
    },
  });

  return createUIMessageStreamResponse({
    stream,
    consumeSseStream: consumeStream,
    ...(streamOptions.conversationId
      ? { headers: { "x-conversation-id": streamOptions.conversationId } }
      : {}),
  });
}
