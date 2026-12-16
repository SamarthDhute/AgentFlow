"use client";

import { getToolOrDynamicToolName, isToolUIPart, type UIMessage } from "ai";
import { useEffect, useState } from "react";

interface GeneratingIndicatorProps {
  messages: UIMessage[];
}

interface StageInfo {
  step: 1 | 2 | 3;
  label: string;
  hasActiveTools: boolean;
  hasStreamedText: boolean;
}

const TOOL_STAGE_LABELS: Record<string, string> = {
  createTask: "Creating task...",
  getAllTasks: "Fetching tasks...",
  getPendingTasks: "Checking pending tasks...",
  getTaskById: "Loading task details...",
  updateTask: "Updating task...",
  completeTask: "Completing task...",
  deleteTask: "Preparing delete confirmation...",
};

function deriveStage(messages: UIMessage[], elapsedStep: 1 | 2): StageInfo {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant") {
    return {
      step: elapsedStep,
      label: elapsedStep === 1 ? "Analyzing request..." : "Fetching context...",
      hasActiveTools: false,
      hasStreamedText: false,
    };
  }

  let runningTool: string | null = null;
  let completedToolCount = 0;
  let hasStreamedText = false;

  for (const part of last.parts) {
    if (part.type === "text" && part.text.trim().length > 0) {
      hasStreamedText = true;
    }
    if (isToolUIPart(part)) {
      const name = getToolOrDynamicToolName(part);
      if (part.state === "input-streaming" || part.state === "input-available") {
        runningTool = name;
      } else if (part.state === "output-available" || part.state === "output-error") {
        completedToolCount += 1;
      }
    }
  }

  if (runningTool) {
    return {
      step: 2,
      label: TOOL_STAGE_LABELS[runningTool] ?? `Running ${runningTool}...`,
      hasActiveTools: true,
      hasStreamedText,
    };
  }

  if (completedToolCount > 0 || hasStreamedText) {
    return {
      step: 3,
      label: hasStreamedText ? "Streaming response..." : "Drafting response...",
      hasActiveTools: completedToolCount > 0,
      hasStreamedText,
    };
  }

  return {
    step: elapsedStep,
    label: elapsedStep === 1 ? "Analyzing request..." : "Fetching context...",
    hasActiveTools: false,
    hasStreamedText: false,
  };
}

export function GeneratingIndicator({ messages }: GeneratingIndicatorProps) {
  const [elapsedStep, setElapsedStep] = useState<1 | 2>(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setElapsedStep(2);
    }, 1100);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  const stage = deriveStage(messages, elapsedStep);

  return (
    <div
      data-testid="generating-indicator"
      aria-live="polite"
      className={`animate-content-settle mr-auto w-full max-w-[92%] rounded-xl border border-slate-200/90 bg-slate-50/90 px-3.5 py-2.5 text-xs text-slate-700 transition-opacity duration-200 ${
        stage.hasStreamedText ? "py-2 opacity-90" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {/* Pattern 2: Morphing glowing orb + staggered dot wave */}
          <span
            aria-hidden="true"
            className="animate-orb-breathe inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-gradient-to-tr from-slate-900 to-blue-500"
          />
          {/* Pattern 1: Stepped status + shimmer sweep */}
          <span className="animate-shimmer-text font-medium">{stage.label}</span>
          <span aria-hidden="true" className="inline-flex items-center gap-0.5">
            <span
              className="animate-dot-wave inline-block h-1 w-1 rounded-full bg-slate-500"
              style={{ animationDelay: "0ms" }}
            />
            <span
              className="animate-dot-wave inline-block h-1 w-1 rounded-full bg-slate-500"
              style={{ animationDelay: "160ms" }}
            />
            <span
              className="animate-dot-wave inline-block h-1 w-1 rounded-full bg-slate-500"
              style={{ animationDelay: "320ms" }}
            />
          </span>
        </div>

        {/* 3-stage mini progress track */}
        <div aria-hidden="true" className="flex items-center gap-1">
          {[1, 2, 3].map((idx) => (
            <span
              key={idx}
              className={`h-1 rounded-full transition-all duration-300 ${
                idx <= stage.step ? "w-3 bg-slate-800" : "w-1.5 bg-slate-300"
              }`}
            />
          ))}
        </div>
      </div>

      {/* Pattern 3: Skeleton blocks before streamed text / tool cards appear */}
      {!stage.hasStreamedText && !stage.hasActiveTools ? (
        <div aria-hidden="true" className="mt-2.5 space-y-1.5">
          <div className="animate-shimmer-bar h-2.5 w-4/5 rounded" />
          <div className="animate-shimmer-bar h-2.5 w-3/5 rounded" />
        </div>
      ) : null}

      <span className="sr-only">Thinking and running tools...</span>
    </div>
  );
}
