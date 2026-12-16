"use client";

import type { FormEvent } from "react";
import { Button } from "@/components/ui/Button";

interface MessageInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  isBusy: boolean;
  disabled?: boolean;
}

export function MessageInput({
  value,
  onChange,
  onSubmit,
  onStop,
  isBusy,
  disabled = false,
}: MessageInputProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!value.trim() || isBusy || disabled) return;
    onSubmit();
  }

  return (
    <form onSubmit={handleSubmit} className="flex gap-2 border-t border-slate-200 bg-white p-3">
      <label htmlFor="agent-chat-input" className="sr-only">
        Chat message
      </label>
      <input
        id="agent-chat-input"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={isBusy || disabled}
        placeholder={
          disabled ? "AI assistant is unavailable" : "Type in English or Hinglish..."
        }
        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
      />
      {isBusy ? (
        <Button variant="secondary" onClick={onStop}>
          Stop
        </Button>
      ) : (
        <Button type="submit" disabled={disabled || !value.trim()}>
          Send
        </Button>
      )}
    </form>
  );
}
