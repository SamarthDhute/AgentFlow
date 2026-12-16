"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolOrDynamicToolName, isToolUIPart } from "ai";
import { useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { Button } from "@/components/ui/Button";
import { MessageInput } from "./MessageInput";
import { MessageList } from "./MessageList";

export interface ChatAvailabilityStatus {
  available: boolean;
  provider?: string;
  modelId?: string;
}

interface ChatPanelProps {
  availabilityOverride?: ChatAvailabilityStatus;
}

const MUTATING_TOOLS = new Set(["createTask", "updateTask", "completeTask"]);

async function fetchChatAvailability(url: string): Promise<ChatAvailabilityStatus> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    return { available: false };
  }
  return (await response.json()) as ChatAvailabilityStatus;
}

function extractFriendlyError(error: Error): string {
  try {
    const parsed = JSON.parse(error.message) as { error?: { message?: string } };
    if (parsed.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Non-JSON error message; fall back below.
  }
  return error.message || "AI assistant is currently unavailable. Please try again.";
}

export function ChatPanel({ availabilityOverride }: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [wasStopped, setWasStopped] = useState(false);
  const refreshedToolCallIds = useRef<Set<string>>(new Set());

  const { mutate } = useSWRConfig();

  const { data: fetchedAvailability } = useSWR<ChatAvailabilityStatus>(
    availabilityOverride ? null : "/api/chat",
    fetchChatAvailability,
    { revalidateOnFocus: false },
  );

  const availability = availabilityOverride ?? fetchedAvailability;
  const isAiUnavailable = availability !== undefined && !availability.available;

  const { messages, sendMessage, status, stop, error, regenerate, clearError } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/chat",
    }),
  });

  const isBusy = status === "submitted" || status === "streaming";

  // FR-CHAT-003: Auto-refresh TasksPanel whenever a mutating tool completes with ok: true
  useEffect(() => {
    let shouldRefreshTasks = false;

    for (const message of messages) {
      if (message.role !== "assistant") continue;
      for (const part of message.parts) {
        if (!isToolUIPart(part) || part.state !== "output-available") continue;
        if (refreshedToolCallIds.current.has(part.toolCallId)) continue;

        const toolName = getToolOrDynamicToolName(part);
        const output = part.output as { ok?: boolean } | undefined;

        if (MUTATING_TOOLS.has(toolName) && output?.ok === true) {
          refreshedToolCallIds.current.add(part.toolCallId);
          shouldRefreshTasks = true;
        }
      }
    }

    if (shouldRefreshTasks) {
      void mutate((key) => typeof key === "string" && key.startsWith("/api/tasks"));
    }
  }, [messages, mutate]);

  function handleSend(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || isBusy || isAiUnavailable) return;
    clearError();
    setWasStopped(false);
    void sendMessage({ text });
    if (!textOverride) {
      setInput("");
    }
  }

  function handleStop() {
    setWasStopped(true);
    stop();
  }

  return (
    <section
      aria-label="AI Assistant Chat"
      className="flex h-[560px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:h-[calc(100vh-5rem)] lg:min-h-[540px]"
    >
      <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">AI Assistant</h2>
          <p className="text-xs text-slate-500">
            {availability?.available && availability.modelId
              ? `${availability.provider} · ${availability.modelId}`
              : "Natural-language task assistant"}
          </p>
        </div>
      </header>

      {isAiUnavailable ? (
        <div
          role="status"
          data-testid="ai-unavailable-banner"
          className="m-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900"
        >
          <p className="font-semibold">AI assistant is currently unavailable</p>
          <p className="mt-1 text-amber-800">
            Configure <code className="font-mono">AI_PROVIDER</code>,{" "}
            <code className="font-mono">AI_MODEL</code>, and your provider API key in{" "}
            <code className="font-mono">.env.local</code> to enable chat. Manual task management
            still works normally.
          </p>
        </div>
      ) : null}

      <MessageList
        messages={messages}
        isBusy={isBusy}
        wasStopped={wasStopped}
        onSuggestionClick={isAiUnavailable ? undefined : (prompt) => handleSend(prompt)}
      />

      {error ? (
        <div
          role="alert"
          className="mx-3 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          <span>{extractFriendlyError(error)}</span>
          <Button variant="secondary" size="sm" onClick={() => void regenerate()}>
            Retry
          </Button>
        </div>
      ) : null}

      <MessageInput
        value={input}
        onChange={setInput}
        onSubmit={() => handleSend()}
        onStop={handleStop}
        isBusy={isBusy}
        disabled={isAiUnavailable}
      />
    </section>
  );
}
