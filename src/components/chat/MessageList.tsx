"use client";

import { getToolOrDynamicToolName, isToolUIPart, type UIMessage } from "ai";
import { ToolCallCard } from "./ToolCallCard";

interface MessageListProps {
  messages: UIMessage[];
  isBusy: boolean;
  wasStopped?: boolean;
  onSuggestionClick?: (prompt: string) => void;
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
}: MessageListProps) {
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
    <div className="flex-1 space-y-3 overflow-y-auto p-3.5 sm:p-4" aria-label="Chat messages">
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
            className={`rounded-xl px-3.5 py-2.5 text-sm ${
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
                  if (!part.text) return null;
                  return (
                    <div key={`${message.id}-text-${index}`} className="whitespace-pre-wrap break-words">
                      {part.text}
                    </div>
                  );
                }

                if (isToolUIPart(part)) {
                  const toolName = getToolOrDynamicToolName(part);
                  return (
                    <ToolCallCard
                      key={`${message.id}-tool-${part.toolCallId}`}
                      toolName={toolName}
                      part={part}
                    />
                  );
                }

                return null;
              })}
            </div>
          </div>
        );
      })}

      {isBusy ? (
        <p className="text-xs text-slate-500" aria-live="polite">
          Thinking and running tools...
        </p>
      ) : null}

      {!isBusy && wasStopped ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
          Response stopped. Any tool calls already marked Success above were saved.
        </p>
      ) : null}
    </div>
  );
}
