"use client";

import type { DynamicToolUIPart, ToolUIPart } from "ai";

export type AnyToolUIPart = ToolUIPart | DynamicToolUIPart;

interface ToolCallCardProps {
  toolName: string;
  part: AnyToolUIPart;
}

type CardStatus = "running" | "success" | "error";

interface EnvelopeLike {
  ok?: boolean;
  data?: Record<string, unknown>;
  error?: { code?: string; message?: string };
}

function summarizeSuccess(toolName: string, data: Record<string, unknown> | undefined): string {
  if (!data) return "Completed.";

  if (toolName === "createTask" && typeof data.title === "string") {
    const due =
      typeof data.dueDateFormatted === "string" ? ` (Due: ${data.dueDateFormatted})` : "";
    return `Created "${data.title}"${due}`;
  }
  if ((toolName === "getAllTasks" || toolName === "getPendingTasks") && typeof data.count === "number") {
    return `Found ${data.count} task${data.count === 1 ? "" : "s"}`;
  }
  if (toolName === "getTaskById" && typeof data.title === "string") {
    return `Loaded "${data.title}"`;
  }
  if (toolName === "updateTask" && typeof data.title === "string") {
    return `Updated "${data.title}"`;
  }
  if (toolName === "completeTask" && typeof data.title === "string") {
    return `Completed "${data.title}"`;
  }
  if (toolName === "deleteTask" && typeof data.summary === "string") {
    return data.summary;
  }

  return "Completed.";
}

function resolveCardDisplay(toolName: string, part: AnyToolUIPart): {
  status: CardStatus;
  summary: string;
} {
  if (part.state === "input-streaming" || part.state === "input-available") {
    return { status: "running", summary: "Running..." };
  }

  if (part.state === "approval-requested" || part.state === "approval-responded") {
    return { status: "running", summary: "Waiting for confirmation..." };
  }

  if (part.state === "output-error") {
    return {
      status: "error",
      summary: part.errorText || "Tool call failed.",
    };
  }

  if (part.state === "output-denied") {
    return {
      status: "error",
      summary: "Tool call was denied.",
    };
  }

  const output = part.output as EnvelopeLike | undefined;
  if (output && typeof output === "object" && output.ok === false) {
    return {
      status: "error",
      summary: output.error?.message || "Operation failed.",
    };
  }

  if (output && typeof output === "object" && output.ok === true) {
    return {
      status: "success",
      summary: summarizeSuccess(toolName, output.data),
    };
  }

  return { status: "success", summary: "Completed." };
}

const STATUS_BADGE: Record<CardStatus, { label: string; classes: string }> = {
  running: {
    label: "Running",
    classes: "border-amber-200 bg-amber-50 text-amber-800",
  },
  success: {
    label: "Success",
    classes: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  error: {
    label: "Error",
    classes: "border-rose-200 bg-rose-50 text-rose-800",
  },
};

export function ToolCallCard({ toolName, part }: ToolCallCardProps) {
  const { status, summary } = resolveCardDisplay(toolName, part);
  const badge = STATUS_BADGE[status];

  const argsText =
    part.input !== undefined ? JSON.stringify(part.input, null, 2) : "{}";

  return (
    <div
      data-testid={`tool-card-${toolName}`}
      data-status={status}
      className="animate-content-settle my-1.5 rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-800 shadow-2xs transition-opacity duration-200"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold text-slate-900">{toolName}</span>
        <span
          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.classes}`}
        >
          {badge.label}
        </span>
      </div>

      {status === "running" ? (
        <div className="mt-1.5 space-y-1.5">
          <p className="animate-shimmer-text text-xs font-medium">{summary}</p>
          <div aria-hidden="true" className="animate-shimmer-bar h-2 w-2/3 rounded" />
        </div>
      ) : (
        <p className="animate-content-settle mt-1 text-xs text-slate-600">{summary}</p>
      )}

      <details className="mt-1.5">
        <summary className="cursor-pointer select-none text-[11px] font-medium text-slate-500 hover:text-slate-700">
          Arguments
        </summary>
        <pre className="mt-1 overflow-x-auto rounded bg-slate-50 p-2 font-mono text-[11px] text-slate-700">
          {argsText}
        </pre>
      </details>
    </div>
  );
}
