"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { ConversationSummaryDto } from "./conversation-api";

interface ConversationSidebarProps {
  conversations: ConversationSummaryDto[];
  activeId: string | null;
  isLoading?: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function ConversationSidebar({
  conversations,
  activeId,
  isLoading = false,
  onSelect,
  onNew,
  onRename,
  onDelete,
}: ConversationSidebarProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deletingTarget, setDeletingTarget] = useState<ConversationSummaryDto | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  const topConversationId = conversations[0]?.id ?? null;
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [activeId, topConversationId]);

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    setIsMutating(true);
    try {
      await onRename(id, trimmed);
      setRenamingId(null);
      setRenameValue("");
    } finally {
      setIsMutating(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingTarget) return;
    setIsMutating(true);
    try {
      await onDelete(deletingTarget.id);
      setDeletingTarget(null);
    } finally {
      setIsMutating(false);
    }
  }

  return (
    <div
      aria-label="Conversation history"
      className="flex flex-col border-b border-slate-200 bg-slate-50/70 p-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Conversations ({conversations.length})
        </span>
        <Button size="sm" variant="secondary" onClick={onNew}>
          + New Chat
        </Button>
      </div>

      {isLoading && conversations.length === 0 ? (
        <p className="mt-2 text-xs text-slate-400">Loading conversations...</p>
      ) : conversations.length === 0 ? (
        <p className="mt-2 text-xs text-slate-500">No saved conversations yet.</p>
      ) : (
        <ul ref={listRef} className="mt-2 flex max-h-36 flex-col gap-1 overflow-y-auto pr-0.5">
          {activeId === null ? (
            <li
              data-testid="new-chat-top-item"
              className="flex items-center justify-between gap-1.5 rounded-lg bg-slate-900 px-2 py-1.5 text-xs font-medium text-white"
            >
              <span className="truncate">New chat</span>
              <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px]">Active</span>
            </li>
          ) : null}
          {conversations.map((conv) => {
            const isActive = conv.id === activeId;
            const displayTitle = conv.title?.trim() || "New conversation";

            if (renamingId === conv.id) {
              return (
                <li key={conv.id}>
                  <form
                    onSubmit={(e) => void handleRenameSubmit(e, conv.id)}
                    className="flex items-center gap-1"
                  >
                    <input
                      type="text"
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      maxLength={200}
                      autoFocus
                      aria-label="Conversation title"
                      className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                    <Button size="sm" type="submit" disabled={isMutating || !renameValue.trim()}>
                      Save
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isMutating}
                      onClick={() => setRenamingId(null)}
                    >
                      Cancel
                    </Button>
                  </form>
                </li>
              );
            }

            return (
              <li
                key={conv.id}
                className={`flex items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-xs ${
                  isActive
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelect(conv.id)}
                  className="min-w-0 flex-1 truncate text-left font-medium focus:outline-none"
                  title={displayTitle}
                >
                  {displayTitle}
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Rename "${displayTitle}"`}
                    onClick={() => {
                      setRenamingId(conv.id);
                      setRenameValue(displayTitle);
                    }}
                    className={`rounded px-1.5 py-0.5 text-[11px] ${
                      isActive
                        ? "text-slate-200 hover:bg-slate-800"
                        : "text-slate-500 hover:bg-slate-200"
                    }`}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete "${displayTitle}"`}
                    onClick={() => setDeletingTarget(conv)}
                    className={`rounded px-1.5 py-0.5 text-[11px] ${
                      isActive
                        ? "text-rose-200 hover:bg-slate-800"
                        : "text-rose-600 hover:bg-rose-50"
                    }`}
                  >
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={deletingTarget !== null}
        title="Delete conversation?"
        description={
          deletingTarget
            ? `Delete "${deletingTarget.title?.trim() || "New conversation"}" and all of its messages?`
            : ""
        }
        confirmLabel="Delete Conversation"
        isLoading={isMutating}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!isMutating) {
            setDeletingTarget(null);
          }
        }}
      />
    </div>
  );
}
