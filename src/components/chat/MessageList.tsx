"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { getToolOrDynamicToolName, isToolUIPart, type UIMessage } from "ai";
import { ConfirmationCard, type ConfirmationCardStatus } from "./ConfirmationCard";
import { GeneratingIndicator } from "./GeneratingIndicator";
import { ToolCallCard } from "./ToolCallCard";

type ResolvedConfirmationOutcome = Exclude<ConfirmationCardStatus, "PENDING">;

interface MessageListProps {
  messages: UIMessage[];
  isBusy: boolean;
  wasStopped?: boolean;
  onSuggestionClick?: (prompt: string) => void;
  onConfirmationResolved?: (outcome: ResolvedConfirmationOutcome) => void;
}

const CONFIRMATION_REF_PATTERN = /\b(Confirmed|Cancelled|Expired):[\s\S]*?\[ref:([0-9a-f-]+)\]/gi;
const INTERNAL_REF_SUFFIX = /\s*\[ref:[0-9a-f-]+\]/gi;
const INLINE_MARKDOWN_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`)/g;

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens = text.split(INLINE_MARKDOWN_PATTERN);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-950">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code key={idx} className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-xs">
          {token.slice(1, -1)}
        </code>
      );
    }
    return token;
  });
}

function extractConfirmationOutcomes(
  messages: ReadonlyArray<UIMessage>,
): Map<string, ResolvedConfirmationOutcome> {
  const outcomes = new Map<string, ResolvedConfirmationOutcome>();

  for (const msg of messages) {
    if (msg.role !== "assistant") continue;
    for (const part of msg.parts) {
      if (part.type !== "text") continue;
      CONFIRMATION_REF_PATTERN.lastIndex = 0;
      let match: RegExpExecArray | null = CONFIRMATION_REF_PATTERN.exec(part.text);
      while (match) {
        const keyword = match[1]?.toUpperCase();
        const confirmationId = match[2];
        if (
          confirmationId &&
          (keyword === "CONFIRMED" || keyword === "CANCELLED" || keyword === "EXPIRED")
        ) {
          outcomes.set(confirmationId, keyword);
        }
        match = CONFIRMATION_REF_PATTERN.exec(part.text);
      }
    }
  }

  return outcomes;
}

interface DeleteConfirmationPayload {
  confirmationId: string;
  title: string;
  summary?: string;
  expiresAt?: string;
}

function getDeleteConfirmationPayload(
  toolName: string,
  part: unknown,
): DeleteConfirmationPayload | null {
  if (toolName !== "deleteTask" || !part || typeof part !== "object") return null;
  const typed = part as { state?: string; output?: unknown };
  if (typed.state !== "output-available" || !typed.output || typeof typed.output !== "object") {
    return null;
  }
  const envelope = typed.output as { ok?: boolean; data?: Record<string, unknown> };
  if (envelope.ok !== true || !envelope.data) return null;
  if (envelope.data.status !== "confirmation_required") return null;
  if (typeof envelope.data.confirmationId !== "string" || typeof envelope.data.title !== "string") {
    return null;
  }

  return {
    confirmationId: envelope.data.confirmationId,
    title: envelope.data.title,
    summary: typeof envelope.data.summary === "string" ? envelope.data.summary : undefined,
    expiresAt: typeof envelope.data.expiresAt === "string" ? envelope.data.expiresAt : undefined,
  };
}

const SAMPLE_PROMPTS = [
  "kal 5 baje milk lana add kar",
  "show my pending tasks",
  "add workout tomorrow 9am high priority",
];

export function MessageList({
  messages,
  isBusy,
  wasStopped = false,
  onSuggestionClick,
  onConfirmationResolved,
}: MessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const previousCountRef = useRef(messages.length);
  const confirmationOutcomes = extractConfirmationOutcomes(messages);

  const lastMessage = messages[messages.length - 1];
  const lastContentSignature = lastMessage
    ? `${lastMessage.id}:${lastMessage.parts.length}:${lastMessage.parts
        .map((part) => (part.type === "text" ? part.text.length : part.type))
        .join(",")}`
    : "";

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const isNewMessage = messages.length > previousCountRef.current;
    previousCountRef.current = messages.length;

    if (isNewMessage && typeof el.scrollTo === "function") {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, lastContentSignature, isBusy]);

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col justify-center gap-3 p-4 text-center">
        <p className="text-sm font-medium text-slate-800">
          Manage your tasks in English or Hinglish
        </p>
        <p className="text-xs text-slate-500">
          Ask me to add, search, update, or complete tasks. Changes sync automatically with the
          tasks panel.
        </p>
        {onSuggestionClick ? (
          <div className="mt-1 flex flex-wrap justify-center gap-1.5">
            {SAMPLE_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => onSuggestionClick(prompt)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100"
              >
                {prompt}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      ref={scrollContainerRef}
      className="flex-1 space-y-3 overflow-y-auto p-3.5 sm:p-4"
      aria-label="Chat messages"
    >
      {messages.map((message) => {
        const isUser = message.role === "user";
        const hasVisibleContent = message.parts.some(
          (part) => (part.type === "text" && part.text.trim().length > 0) || isToolUIPart(part),
        );

        if (!isUser && !hasVisibleContent) {
          return null;
        }

        return (
          <div
            key={message.id}
            className={`animate-content-settle rounded-xl px-3.5 py-2.5 text-sm ${
              isUser
                ? "ml-auto max-w-[88%] bg-slate-900 text-white"
                : "mr-auto max-w-[92%] border border-slate-200 bg-slate-50 text-slate-900"
            }`}
          >
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide opacity-70">
              {isUser ? "You" : "AgentFlow"}
            </div>

            <div className="space-y-1.5">
              {message.parts.map((part, index) => {
                if (part.type === "text") {
                  const displayText = part.text.replace(INTERNAL_REF_SUFFIX, "");
                  if (!displayText) return null;
                  return (
                    <div key={`${message.id}-text-${index}`} className="whitespace-pre-wrap break-words">
                      {isUser ? displayText : renderInlineMarkdown(displayText)}
                    </div>
                  );
                }

                if (isToolUIPart(part)) {
                  const toolName = getToolOrDynamicToolName(part);
                  const deleteConfirmation = getDeleteConfirmationPayload(toolName, part);
                  return (
                    <div key={`${message.id}-tool-${part.toolCallId}`}>
                      <ToolCallCard toolName={toolName} part={part} />
                      {deleteConfirmation ? (
                        <ConfirmationCard
                          confirmationId={deleteConfirmation.confirmationId}
                          title={deleteConfirmation.title}
                          summary={deleteConfirmation.summary}
                          expiresAt={deleteConfirmation.expiresAt}
                          resolvedOutcome={confirmationOutcomes.get(
                            deleteConfirmation.confirmationId,
                          )}
                          onResolved={onConfirmationResolved}
                        />
                      ) : null}
                    </div>
                  );
                }

                return null;
              })}
            </div>
          </div>
        );
      })}

      {isBusy ? <GeneratingIndicator messages={messages} /> : null}

      {!isBusy && wasStopped ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
          Response stopped. Any tool calls already marked Success above were saved.
        </p>
      ) : null}
    </div>
  );
}
