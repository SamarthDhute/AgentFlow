"use client";

import { useState } from "react";
import useSWR from "swr";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { CreateTaskInput, UpdateTaskInput } from "@/validation/task.schema";
import { TaskFilters } from "./TaskFilters";
import { TaskForm } from "./TaskForm";
import { TaskList } from "./TaskList";
import {
  buildTasksUrl,
  completeTaskRequest,
  createTaskRequest,
  deleteTaskRequest,
  fetchTasks,
  updateTaskRequest,
  type TaskFilterState,
  type TaskItemDto,
} from "./task-api";

const DEFAULT_FILTERS: TaskFilterState = {
  status: "all",
  priority: "ALL",
  q: "",
  sortBy: "createdAt",
  sortOrder: "desc",
};

export function TasksPanel() {
  const [filters, setFilters] = useState<TaskFilterState>(DEFAULT_FILTERS);
  const [isCreating, setIsCreating] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItemDto | null>(null);
  const [deletingTask, setDeletingTask] = useState<TaskItemDto | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const tasksKey = buildTasksUrl(filters);
  const {
    data: tasks,
    error,
    isLoading,
    mutate,
  } = useSWR<TaskItemDto[]>(tasksKey, fetchTasks, {
    revalidateOnFocus: false,
  });

  const hasActiveFilters =
    filters.status !== "all" || filters.priority !== "ALL" || filters.q.trim().length > 0;

  const pendingCount = tasks ? tasks.filter((t) => !t.completed).length : 0;
  const overdueCount = tasks ? tasks.filter((t) => t.overdue).length : 0;

  async function handleCreateSubmit(payload: CreateTaskInput | UpdateTaskInput) {
    setIsSubmitting(true);
    setFormError(null);
    try {
      await createTaskRequest(payload as CreateTaskInput);
      setIsCreating(false);
      await mutate();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create task.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleEditSubmit(payload: CreateTaskInput | UpdateTaskInput) {
    if (!editingTask) return;
    setIsSubmitting(true);
    setFormError(null);
    try {
      await updateTaskRequest(editingTask.id, payload as UpdateTaskInput);
      setEditingTask(null);
      await mutate();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to update task.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleToggleComplete(task: TaskItemDto) {
    setBusyTaskId(task.id);
    setActionError(null);
    try {
      if (task.completed) {
        await updateTaskRequest(task.id, { completed: false });
      } else {
        await completeTaskRequest(task.id);
      }
      await mutate();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to update task status.");
    } finally {
      setBusyTaskId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingTask) return;
    setIsDeleting(true);
    setActionError(null);
    try {
      await deleteTaskRequest(deletingTask.id);
      setDeletingTask(null);
      await mutate();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to delete task.");
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">AgentFlow Tasks</h1>
          <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
            {tasks
              ? `${tasks.length} shown · ${pendingCount} pending${overdueCount > 0 ? ` · ${overdueCount} overdue` : ""}`
              : "Manage your tasks (times shown in 12-hour format, Asia/Kolkata)"}
          </p>
        </div>

        <Button
          onClick={() => {
            setEditingTask(null);
            setFormError(null);
            setIsCreating((prev) => !prev);
          }}
        >
          {isCreating ? "Close Form" : "+ New Task"}
        </Button>
      </header>

      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-medium underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {isCreating ? (
        <TaskForm
          mode="create"
          isSubmitting={isSubmitting}
          errorMessage={formError}
          onSubmit={handleCreateSubmit}
          onCancel={() => {
            setIsCreating(false);
            setFormError(null);
          }}
        />
      ) : null}

      {editingTask ? (
        <TaskForm
          key={editingTask.id}
          mode="edit"
          initialTask={editingTask}
          isSubmitting={isSubmitting}
          errorMessage={formError}
          onSubmit={handleEditSubmit}
          onCancel={() => {
            setEditingTask(null);
            setFormError(null);
          }}
        />
      ) : null}

      <TaskFilters filters={filters} onChange={setFilters} />

      <TaskList
        tasks={tasks}
        isLoading={isLoading}
        error={error}
        busyTaskId={busyTaskId}
        hasActiveFilters={hasActiveFilters}
        onRetry={() => void mutate()}
        onCreateClick={() => {
          setEditingTask(null);
          setFormError(null);
          setIsCreating(true);
        }}
        onToggleComplete={(t) => void handleToggleComplete(t)}
        onEdit={(t) => {
          setIsCreating(false);
          setFormError(null);
          setEditingTask(t);
        }}
        onDelete={(t) => setDeletingTask(t)}
      />

      <ConfirmDialog
        open={deletingTask !== null}
        title="Delete task?"
        description={
          deletingTask
            ? `Are you sure you want to delete "${deletingTask.title}"? This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete Task"
        isLoading={isDeleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!isDeleting) {
            setDeletingTask(null);
          }
        }}
      />
    </div>
  );
}
