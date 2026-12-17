"use client";

import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  getToolOrDynamicToolName,
  isToolUIPart,
  type UIMessage,
} from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { Button } from "@/components/ui/Button";
import {
  deleteConversationRequest,
  fetchConversationDetail,
  fetchConversations,
  fetchConversationTrace,
  renameConversationRequest,
  type ConversationSummaryDto,
  type ToolCallLogItem,
} from "./conversation-api";
import type { ConfirmationCardStatus } from "./ConfirmationCard";
import { ConversationSidebar } from "./ConversationSidebar";
import { MessageInput } from "./MessageInput";
import { MessageList } from "./MessageList";
import { TracePanel, type TokenUsageSummary } from "./TracePanel";
import {
  resolveSpeechLanguageForReply,
  speakAssistantReply,
  stopSpeaking,
  type DetectedVoiceLanguage,
  type VoiceLanguageSetting,
} from "./voice";

export interface ChatAvailabilityStatus {
  available: boolean;
  provider?: string;
  modelId?: string;
}

interface ChatPanelProps {
  availabilityOverride?: ChatAvailabilityStatus;
}

const ACTIVE_CONVERSATION_STORAGE_KEY = "agentflow:activeConversationId";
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
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [traceOpen, setTraceOpen] = useState(false);
  const [trace, setTrace] = useState<ToolCallLogItem[]>([]);
  const [isLoadingTrace, setIsLoadingTrace] = useState(false);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguageSetting>("auto");
  const [detectedVoiceLanguage, setDetectedVoiceLanguage] = useState<DetectedVoiceLanguage | null>(
    null,
  );
  const [autoSendVoice, setAutoSendVoice] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);

  const hasInitializedRef = useRef(false);
  const refreshedToolCallIds = useRef<Set<string>>(new Set());
  const lastSpokenMessageIdRef = useRef<string | null>(null);

  const { mutate } = useSWRConfig();

  const { data: fetchedAvailability } = useSWR<ChatAvailabilityStatus>(
    availabilityOverride ? null : "/api/chat",
    fetchChatAvailability,
    { revalidateOnFocus: false },
  );

  const {
    data: conversations = [],
    isLoading: isLoadingConversations,
    mutate: mutateConversations,
  } = useSWR<ConversationSummaryDto[]>("/api/conversations", fetchConversations, {
    revalidateOnFocus: false,
  });

  const availability = availabilityOverride ?? fetchedAvailability;
  const isAiUnavailable = availability !== undefined && !availability.available;

  const setActiveConversation = useCallback((id: string | null) => {
    setActiveConversationId(id);
    if (typeof window !== "undefined") {
      if (id) {
        window.localStorage.setItem(ACTIVE_CONVERSATION_STORAGE_KEY, id);
      } else {
        window.localStorage.removeItem(ACTIVE_CONVERSATION_STORAGE_KEY);
      }
    }
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages }) => {
          const currentId =
            typeof window !== "undefined"
              ? window.localStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY)
              : null;
          return {
            body: {
              conversationId: currentId ?? undefined,
              message: messages[messages.length - 1],
            },
          };
        },
        fetch: async (inputUrl, init) => {
          const response = await fetch(inputUrl, init);
          const serverConvId = response.headers.get("x-conversation-id");
          if (serverConvId) {
            const storedId =
              typeof window !== "undefined"
                ? window.localStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY)
                : null;
            setActiveConversation(serverConvId);
            if (serverConvId !== storedId) {
              void mutateConversations();
            }
          }
          return response;
        },
      }),
    [mutateConversations, setActiveConversation],
  );

  const loadTrace = useCallback(async (conversationId: string | null) => {
    if (!conversationId) {
      setTrace([]);
      setTraceError(null);
      return;
    }

    setIsLoadingTrace(true);
    setTraceError(null);
    try {
      const entries = await fetchConversationTrace(conversationId);
      setTrace(entries);
    } catch (err) {
      setTraceError(err instanceof Error ? err.message : "Could not load execution trace.");
    } finally {
      setIsLoadingTrace(false);
    }
  }, []);

  const {
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    error,
    regenerate,
    clearError,
  } = useChat({
    transport,
    onFinish: () => {
      void mutateConversations();
      if (traceOpen) {
        const currentId =
          typeof window !== "undefined"
            ? window.localStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY)
            : activeConversationId;
        void loadTrace(currentId ?? activeConversationId);
      }
    },
  });

  const isBusy = status === "submitted" || status === "streaming";

  const applyLoadedConversation = useCallback(
    (id: string, uiMessages: UIMessage[]) => {
      for (const msg of uiMessages) {
        for (const part of msg.parts) {
          if (isToolUIPart(part)) {
            refreshedToolCallIds.current.add(part.toolCallId);
          }
        }
      }
      const lastMsg = uiMessages[uiMessages.length - 1];
      lastSpokenMessageIdRef.current = lastMsg?.id ?? null;
      setActiveConversation(id);
      setMessages(uiMessages);
      setWasStopped(false);
      clearError();
      if (traceOpen) {
        void loadTrace(id);
      }
    },
    [clearError, loadTrace, setActiveConversation, setMessages, traceOpen],
  );

  const loadConversation = useCallback(
    async (id: string) => {
      setHistoryError(null);
      try {
        const detail = await fetchConversationDetail(id);
        const uiMessages: UIMessage[] = detail.messages.map((m) => ({
          id: m.id,
          role: m.role,
          parts: m.parts,
        }));
        applyLoadedConversation(id, uiMessages);
      } catch (err) {
        setHistoryError(err instanceof Error ? err.message : "Failed to load conversation.");
        if (activeConversationId === id) {
          setActiveConversation(null);
        }
      }
    },
    [activeConversationId, applyLoadedConversation, setActiveConversation],
  );

  // Restore last active conversation (or newest) on initial mount
  useEffect(() => {
    if (hasInitializedRef.current || isLoadingConversations) return;
    if (conversations.length === 0) return;
    hasInitializedRef.current = true;

    const storedId =
      typeof window !== "undefined"
        ? window.localStorage.getItem(ACTIVE_CONVERSATION_STORAGE_KEY)
        : null;
    const match = storedId ? conversations.find((c) => c.id === storedId) : undefined;
    const target = match ?? conversations[0];
    if (!target) return;

    let cancelled = false;
    fetchConversationDetail(target.id)
      .then((detail) => {
        if (cancelled) return;
        const uiMessages: UIMessage[] = detail.messages.map((m) => ({
          id: m.id,
          role: m.role,
          parts: m.parts,
        }));
        applyLoadedConversation(target.id, uiMessages);
      })
      .catch((err) => {
        if (cancelled) return;
        setHistoryError(err instanceof Error ? err.message : "Failed to load conversation.");
      });

    return () => {
      cancelled = true;
    };
  }, [applyLoadedConversation, conversations, isLoadingConversations]);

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

  // FR-VOICE-003: Speak finished assistant replies aloud when speakReplies is enabled
  useEffect(() => {
    if (!speakReplies || status !== "ready") return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return;
    if (lastSpokenMessageIdRef.current === last.id) return;

    const fullText = last.parts
      .filter((part): part is Extract<UIMessage["parts"][number], { type: "text" }> => part.type === "text")
      .map((part) => part.text)
      .join(" ")
      .trim();

    if (!fullText) return;
    lastSpokenMessageIdRef.current = last.id;
    const speechLang = resolveSpeechLanguageForReply(
      fullText,
      voiceLanguage,
      detectedVoiceLanguage,
    );
    speakAssistantReply(fullText, speechLang);
  }, [detectedVoiceLanguage, messages, speakReplies, status, voiceLanguage]);

  function handleNewChat() {
    if (isBusy) stop();
    stopSpeaking();
    lastSpokenMessageIdRef.current = null;
    setDetectedVoiceLanguage(null);
    setActiveConversation(null);
    setMessages([]);
    setTrace([]);
    setTraceError(null);
    setWasStopped(false);
    setHistoryError(null);
    clearError();
  }

  async function handleRenameConversation(id: string, title: string) {
    await renameConversationRequest(id, title);
    await mutateConversations();
  }

  async function handleDeleteConversation(id: string) {
    await deleteConversationRequest(id);
    const updatedList = await mutateConversations();
    if (activeConversationId === id) {
      const next = updatedList?.find((c) => c.id !== id);
      if (next) {
        await loadConversation(next.id);
      } else {
        handleNewChat();
      }
    }
  }

  function handleSend(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || isBusy || isAiUnavailable) return;
    clearError();
    setHistoryError(null);
    setWasStopped(false);
    void sendMessage({ text });
    if (!textOverride) {
      setInput("");
    }
  }

  function handleStop() {
    setWasStopped(true);
    stop();
    stopSpeaking();
    void mutateConversations();
    if (traceOpen && activeConversationId) {
      void loadTrace(activeConversationId);
    }
  }

  function handleToggleTrace() {
    const nextOpen = !traceOpen;
    setTraceOpen(nextOpen);
    if (nextOpen) {
      void loadTrace(activeConversationId);
    }
  }

  function handleConfirmationResolved(outcome: Exclude<ConfirmationCardStatus, "PENDING">) {
    if (outcome === "CONFIRMED") {
      void mutate((key) => typeof key === "string" && key.startsWith("/api/tasks"));
    }
    if (activeConversationId) {
      void loadConversation(activeConversationId);
    }
  }

  const latestTokenUsage = useMemo<TokenUsageSummary | null>(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i];
      if (msg?.role !== "assistant") continue;
      const meta = msg.metadata as { usage?: TokenUsageSummary } | undefined;
      if (meta?.usage) return meta.usage;
    }
    return null;
  }, [messages]);

  return (
    <section
      aria-label="AI Assistant Chat"
      className="flex h-[580px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:h-[calc(100vh-4rem)] lg:min-h-[560px]"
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

        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={handleNewChat}
            aria-label="Start new chat"
          >
            + New
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={handleToggleTrace}
            aria-expanded={traceOpen}
          >
            {traceOpen ? "Hide Trace" : "Trace"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setSidebarOpen((prev) => !prev)}
            aria-expanded={sidebarOpen}
          >
            {sidebarOpen ? "Hide History" : "History"}
          </Button>
        </div>
      </header>

      {traceOpen ? (
        <TracePanel
          trace={trace}
          isLoading={isLoadingTrace}
          error={traceError}
          tokenUsage={latestTokenUsage}
          onRefresh={() => void loadTrace(activeConversationId)}
        />
      ) : null}

      {sidebarOpen ? (
        <ConversationSidebar
          conversations={conversations}
          activeId={activeConversationId}
          isLoading={isLoadingConversations}
          onSelect={(id) => void loadConversation(id)}
          onNew={handleNewChat}
          onRename={handleRenameConversation}
          onDelete={handleDeleteConversation}
        />
      ) : null}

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

      {historyError ? (
        <div
          role="alert"
          className="mx-3 mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          {historyError}
        </div>
      ) : null}

      <MessageList
        messages={messages}
        isBusy={isBusy}
        wasStopped={wasStopped}
        onSuggestionClick={isAiUnavailable ? undefined : (prompt) => handleSend(prompt)}
        onConfirmationResolved={handleConfirmationResolved}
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
        onSubmit={(textOverride) => handleSend(textOverride)}
        onStop={handleStop}
        isBusy={isBusy}
        disabled={isAiUnavailable}
        aiAvailable={!isAiUnavailable}
        voiceLanguage={voiceLanguage}
        onVoiceLanguageChange={(lang) => {
          setVoiceLanguage(lang);
          if (lang !== "auto") {
            setDetectedVoiceLanguage(null);
          }
        }}
        detectedVoiceLanguage={detectedVoiceLanguage}
        onDetectedVoiceLanguageChange={setDetectedVoiceLanguage}
        autoSendVoice={autoSendVoice}
        onAutoSendVoiceChange={setAutoSendVoice}
        speakReplies={speakReplies}
        onSpeakRepliesChange={(enabled) => {
          if (!enabled) stopSpeaking();
          setSpeakReplies(enabled);
        }}
      />
    </section>
  );
}
