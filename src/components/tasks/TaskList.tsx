"use client";

import { Button } from "@/components/ui/Button";
import type { TaskItemDto } from "./task-api";
import { TaskItem } from "./TaskItem";

interface TaskListProps {
  tasks: TaskItemDto[] | undefined;
  isLoading: boolean;
  error: Error | undefined;
  busyTaskId: string | null;
  hasActiveFilters: boolean;
  onRetry: () => void;
  onCreateClick: () => void;
  onToggleComplete: (task: TaskItemDto) => void;
  onEdit: (task: TaskItemDto) => void;
  onDelete: (task: TaskItemDto) => void;
}

export function TaskList({
  tasks,
  isLoading,
  error,
  busyTaskId,
  hasActiveFilters,
  onRetry,
  onCreateClick,
  onToggleComplete,
  onEdit,
  onDelete,
}: TaskListProps) {
  if (isLoading && !tasks) {
    return (
      <div className="space-y-3" aria-label="Loading tasks">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white p-4"
          />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-col items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 sm:flex-row sm:items-center"
      >
        <div>
          <h3 className="text-sm font-semibold text-rose-900">Could not load tasks</h3>
          <p className="mt-0.5 text-xs text-rose-700">{error.message}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }

  if (!tasks || tasks.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <h3 className="text-sm font-semibold text-slate-900">
          {hasActiveFilters ? "No tasks match your filters" : "No tasks yet"}
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          {hasActiveFilters
            ? "Try clearing your search or changing status and priority filters."
            : "Create your first task to start organizing your schedule."}
        </p>
        {!hasActiveFilters ? (
          <div className="mt-4">
            <Button onClick={onCreateClick}>Add your first task</Button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {tasks.map((task) => (
        <TaskItem
          key={task.id}
          task={task}
          isBusy={busyTaskId === task.id}
          onToggleComplete={onToggleComplete}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))}
    </div>
  );
}
