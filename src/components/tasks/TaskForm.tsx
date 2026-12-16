"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import type { CreateTaskInput, TaskPriority, UpdateTaskInput } from "@/validation/task.schema";
import type { TaskItemDto } from "./task-api";

interface TaskFormProps {
  mode: "create" | "edit";
  initialTask?: TaskItemDto;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onSubmit: (payload: CreateTaskInput | UpdateTaskInput) => Promise<void>;
  onCancel: () => void;
}

function toZonedDateAndTimeInputs(isoUtc: string | null): { date: string; time: string } {
  if (!isoUtc) {
    return { date: "", time: "" };
  }
  const dateObj = new Date(isoUtc);
  if (Number.isNaN(dateObj.getTime())) {
    return { date: "", time: "" };
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(dateObj);

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = part.value;
    }
  }

  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour}:${map.minute}`,
  };
}

export function TaskForm({
  mode,
  initialTask,
  isSubmitting = false,
  errorMessage = null,
  onSubmit,
  onCancel,
}: TaskFormProps) {
  const initialDue = toZonedDateAndTimeInputs(initialTask?.dueDate ?? null);

  const [title, setTitle] = useState(initialTask?.title ?? "");
  const [description, setDescription] = useState(initialTask?.description ?? "");
  const [priority, setPriority] = useState<TaskPriority>(initialTask?.priority ?? "MEDIUM");
  const [dueDatePart, setDueDatePart] = useState(initialDue.date);
  const [dueTimePart, setDueTimePart] = useState(initialDue.time);
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setLocalError("Title is required.");
      return;
    }
    setLocalError(null);

    const trimmedDesc = description.trim();
    const dueDateValue = dueDatePart
      ? dueTimePart
        ? `${dueDatePart}T${dueTimePart}`
        : dueDatePart
      : null;

    if (mode === "create") {
      const payload: CreateTaskInput = {
        title: trimmedTitle,
        description: trimmedDesc ? trimmedDesc : null,
        priority,
        ...(dueDateValue ? { dueDate: dueDateValue } : {}),
      };
      await onSubmit(payload);
      return;
    }

    const payload: UpdateTaskInput = {
      title: trimmedTitle,
      description: trimmedDesc ? trimmedDesc : null,
      priority,
      dueDate: dueDateValue,
    };
    await onSubmit(payload);
  }

  const displayedError = localError ?? errorMessage;

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
      aria-label={mode === "create" ? "Create task" : "Edit task"}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">
          {mode === "create" ? "New Task" : "Edit Task"}
        </h2>
      </div>

      {displayedError ? (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {displayedError}
        </p>
      ) : null}

      <div className="mt-4 space-y-3.5">
        <div>
          <label htmlFor="task-title" className="block text-xs font-medium text-slate-700">
            Title <span className="text-rose-600">*</span>
          </label>
          <input
            id="task-title"
            type="text"
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Buy groceries"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div>
          <label htmlFor="task-description" className="block text-xs font-medium text-slate-700">
            Description
          </label>
          <textarea
            id="task-description"
            rows={2}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional notes..."
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="task-priority" className="block text-xs font-medium text-slate-700">
              Priority
            </label>
            <select
              id="task-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            >
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
            </select>
          </div>

          <div>
            <label htmlFor="task-due-date" className="block text-xs font-medium text-slate-700">
              Due Date
            </label>
            <input
              id="task-due-date"
              type="date"
              value={dueDatePart}
              onChange={(e) => {
                setDueDatePart(e.target.value);
                if (!e.target.value) {
                  setDueTimePart("");
                }
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
          </div>

          <div>
            <label htmlFor="task-due-time" className="block text-xs font-medium text-slate-700">
              Due Time <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              id="task-due-time"
              type="time"
              disabled={!dueDatePart}
              value={dueTimePart}
              onChange={(e) => setDueTimePart(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
            />
            <p className="mt-1 text-[11px] text-slate-500">Empty time defaults to 11:59 PM</p>
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving..." : mode === "create" ? "Add Task" : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
