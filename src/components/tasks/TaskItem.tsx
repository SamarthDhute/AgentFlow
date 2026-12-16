"use client";

import { Button } from "@/components/ui/Button";
import type { TaskPriority } from "@/validation/task.schema";
import type { TaskItemDto } from "./task-api";

interface TaskItemProps {
  task: TaskItemDto;
  isBusy?: boolean;
  onToggleComplete: (task: TaskItemDto) => void;
  onEdit: (task: TaskItemDto) => void;
  onDelete: (task: TaskItemDto) => void;
}

const PRIORITY_STYLES: Record<TaskPriority, string> = {
  HIGH: "bg-rose-100 text-rose-800 border-rose-200",
  MEDIUM: "bg-amber-100 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
};

export function TaskItem({
  task,
  isBusy = false,
  onToggleComplete,
  onEdit,
  onDelete,
}: TaskItemProps) {
  const containerClasses = task.overdue
    ? "border-rose-300 bg-rose-50/40"
    : task.completed
      ? "border-slate-200 bg-slate-50/70"
      : "border-slate-200 bg-white";

  return (
    <article
      className={`rounded-xl border p-3.5 shadow-xs transition-colors sm:p-4 ${containerClasses}`}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={task.completed}
          disabled={isBusy}
          onChange={() => onToggleComplete(task)}
          aria-label={
            task.completed
              ? `Mark "${task.title}" as pending`
              : `Mark "${task.title}" as completed`
          }
          className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-slate-900 focus:ring-2 focus:ring-slate-900"
        />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              className={`break-words text-sm font-semibold sm:text-base ${
                task.completed ? "text-slate-500 line-through" : "text-slate-900"
              }`}
            >
              {task.title}
            </h3>

            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${PRIORITY_STYLES[task.priority]}`}
            >
              {task.priority}
            </span>

            {task.overdue ? (
              <span className="inline-flex items-center rounded-full border border-rose-300 bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                Overdue
              </span>
            ) : null}

            {task.completed ? (
              <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                Completed
              </span>
            ) : null}
          </div>

          {task.description ? (
            <p
              className={`mt-1 break-words text-xs sm:text-sm ${
                task.completed ? "text-slate-400" : "text-slate-600"
              }`}
            >
              {task.description}
            </p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className={`text-xs ${task.overdue ? "font-medium text-rose-700" : "text-slate-500"}`}>
              {task.dueDateFormatted ? `Due: ${task.dueDateFormatted}` : "No due date"}
            </p>

            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={() => onEdit(task)}
                aria-label={`Edit "${task.title}"`}
              >
                Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={() => onDelete(task)}
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                aria-label={`Delete "${task.title}"`}
              >
                Delete
              </Button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
