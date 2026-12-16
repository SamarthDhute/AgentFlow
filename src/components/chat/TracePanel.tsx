"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import type { ToolCallLogItem } from "./conversation-api";

export interface TokenUsageSummary {
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
}

interface TracePanelProps {
  trace: ToolCallLogItem[];
  isLoading: boolean;
  error: string | null;
  tokenUsage?: TokenUsageSummary | null;
  onRefresh?: () => void;
}

export function TracePanel({
  trace,
  isLoading,
  error,
  tokenUsage,
  onRefresh,
}: TracePanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const totalDurationMs = trace.reduce((sum, entry) => sum + entry.durationMs, 0);

  return (
    <section
      aria-label="Agent execution trace"
      data-testid="trace-panel"
      className="max-h-56 overflow-y-auto border-b border-slate-200 bg-slate-50/90 px-3.5 py-2.5 text-xs text-slate-700"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-900">Execution Trace</span>
          <span className="text-slate-500">
            {trace.length} tool call{trace.length === 1 ? "" : "s"} · {totalDurationMs} ms
          </span>
          {tokenUsage && (tokenUsage.totalTokens ?? tokenUsage.inputTokens ?? tokenUsage.outputTokens) != null ? (
            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
              tokens: {tokenUsage.inputTokens ?? 0} in / {tokenUsage.outputTokens ?? 0} out
              {tokenUsage.totalTokens != null ? ` (${tokenUsage.totalTokens} total)` : ""}
            </span>
          ) : null}
        </div>

        {onRefresh ? (
          <Button size="sm" variant="ghost" onClick={onRefresh} disabled={isLoading}>
            {isLoading ? "Loading..." : "Refresh"}
          </Button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-rose-700">
          {error}
        </p>
      ) : null}

      {!isLoading && !error && trace.length === 0 ? (
        <p className="mt-2 text-slate-500">No tool calls recorded in this conversation yet.</p>
      ) : null}

      {trace.length > 0 ? (
        <ol className="mt-2 space-y-1.5">
          {trace.map((entry) => {
            const isExpanded = expandedId === entry.id;
            const isError = entry.status === "error";
            return (
              <li
                key={entry.id}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                      Step {entry.stepIndex + 1}
                    </span>
                    <span className="font-mono font-semibold text-slate-900">{entry.toolName}</span>
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                        isError
                          ? "border-rose-200 bg-rose-50 text-rose-800"
                          : "border-emerald-200 bg-emerald-50 text-emerald-800"
                      }`}
                    >
                      {entry.status}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-slate-500">{entry.durationMs} ms</span>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                      className="text-[11px] font-medium text-slate-600 underline hover:text-slate-900"
                    >
                      {isExpanded ? "Hide" : "Details"}
                    </button>
                  </div>
                </div>

                {isExpanded ? (
                  <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-1.5">
                    <div>
                      <span className="font-semibold text-slate-600">Arguments:</span>
                      <pre className="mt-0.5 overflow-x-auto rounded bg-slate-50 p-1.5 font-mono text-[10px] text-slate-700">
                        {JSON.stringify(entry.arguments, null, 2)}
                      </pre>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-600">Result:</span>
                      <pre className="mt-0.5 overflow-x-auto rounded bg-slate-50 p-1.5 font-mono text-[10px] text-slate-700">
                        {JSON.stringify(entry.result, null, 2)}
                      </pre>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
