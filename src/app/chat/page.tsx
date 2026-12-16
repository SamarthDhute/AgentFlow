"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";

function extractFriendlyError(error: Error): string {
  try {
    const parsed = JSON.parse(error.message) as { error?: { message?: string } };
    if (parsed.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Use generic fallback below when response is not JSON
  }
  return error.message || "AI assistant is currently unavailable. Please try again.";
}

export default function TempChatPage() {
  const [input, setInput] = useState("");
  const { messages, sendMessage, status, stop, error, regenerate, clearError } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/chat",
    }),
  });

  const isBusy = status === "submitted" || status === "streaming";

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isBusy) return;
    clearError();
    void sendMessage({ text: trimmed });
    setInput("");
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-4 py-6">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">AgentFlow Chat (Phase 2 Test)</h1>
          <p className="text-xs text-slate-600">
            Streaming check only — task tools arrive in Phase 3.
          </p>
        </div>
        <Link
          href="/"
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Back to Tasks
        </Link>
      </header>

      <section
        aria-label="Chat messages"
        className="my-4 flex-1 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4"
      >
        {messages.length === 0 ? (
          <p className="text-sm text-slate-500">
            Send a message in English or Hinglish to test streaming from the configured model.
          </p>
        ) : null}

        {messages.map((message) => {
          const text = message.parts
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("");

          return (
            <div
              key={message.id}
              className={`rounded-lg px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                message.role === "user"
                  ? "ml-auto max-w-[85%] bg-slate-900 text-white"
                  : "mr-auto max-w-[85%] border border-slate-200 bg-slate-50 text-slate-900"
              }`}
            >
              <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide opacity-70">
                {message.role === "user" ? "You" : "AgentFlow"}
              </div>
              <div>{text}</div>
            </div>
          );
        })}

        {isBusy ? <p className="text-xs text-slate-500">Streaming response...</p> : null}
      </section>

      {error ? (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800"
        >
          <span>{extractFriendlyError(error)}</span>
          <Button variant="secondary" size="sm" onClick={() => void regenerate()}>
            Retry
          </Button>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="flex gap-2">
        <label htmlFor="chat-input" className="sr-only">
          Message
        </label>
        <input
          id="chat-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isBusy}
          placeholder="Ask something..."
          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
        />
        {isBusy ? (
          <Button variant="secondary" onClick={() => stop()}>
            Stop
          </Button>
        ) : (
          <Button type="submit" disabled={!input.trim()}>
            Send
          </Button>
        )}
      </form>
    </main>
  );
}

