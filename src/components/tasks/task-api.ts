import type {
  CreateTaskInput,
  SortOrder,
  TaskPriority,
  TaskSortBy,
  TaskStatusFilter,
  UpdateTaskInput,
} from "@/validation/task.schema";

export interface TaskItemDto {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  completed: boolean;
  dueDate: string | null;
  dueDateFormatted: string | null;
  overdue: boolean;
  priority: TaskPriority;
  createdAt: string;
  updatedAt: string;
}

export interface TaskFilterState {
  status: TaskStatusFilter;
  priority: TaskPriority | "ALL";
  q: string;
  sortBy: TaskSortBy;
  sortOrder: SortOrder;
}

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function parseErrorResponse(response: Response): Promise<never> {
  try {
    const body = (await response.json()) as {
      error?: { code?: string; message?: string };
    };
    throw new ApiClientError(
      body.error?.code ?? "INTERNAL",
      body.error?.message ?? "Something went wrong.",
      response.status,
    );
  } catch (err) {
    if (err instanceof ApiClientError) {
      throw err;
    }
    throw new ApiClientError("INTERNAL", "Request failed. Please try again.", response.status);
  }
}

export function buildTasksUrl(filters: TaskFilterState): string {
  const params = new URLSearchParams();
  params.set("status", filters.status);
  if (filters.priority !== "ALL") {
    params.set("priority", filters.priority);
  }
  if (filters.q.trim()) {
    params.set("q", filters.q.trim());
  }
  params.set("sortBy", filters.sortBy);
  params.set("sortOrder", filters.sortOrder);
  return `/api/tasks?${params.toString()}`;
}

export async function fetchTasks(url: string): Promise<TaskItemDto[]> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    return parseErrorResponse(response);
  }
  const data = (await response.json()) as { tasks: TaskItemDto[] };
  return data.tasks;
}

export async function createTaskRequest(input: CreateTaskInput): Promise<TaskItemDto> {
  const response = await fetch("/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    return parseErrorResponse(response);
  }
  return (await response.json()) as TaskItemDto;
}

export async function updateTaskRequest(id: string, input: UpdateTaskInput): Promise<TaskItemDto> {
  const response = await fetch(`/api/tasks/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    return parseErrorResponse(response);
  }
  return (await response.json()) as TaskItemDto;
}

export async function completeTaskRequest(id: string): Promise<TaskItemDto> {
  const response = await fetch(`/api/tasks/${id}/complete`, {
    method: "POST",
  });
  if (!response.ok) {
    return parseErrorResponse(response);
  }
  return (await response.json()) as TaskItemDto;
}

export async function deleteTaskRequest(id: string): Promise<void> {
  const response = await fetch(`/api/tasks/${id}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    return parseErrorResponse(response);
  }
}
