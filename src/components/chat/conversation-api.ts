import type { UIMessage } from "ai";

export interface ConversationSummaryDto {
  id: string;
  userId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedMessageItem {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  parts: UIMessage["parts"];
  createdAt: string;
}

export interface ConversationDetailResponse {
  conversation: ConversationSummaryDto;
  messages: PersistedMessageItem[];
}

export interface ToolCallLogItem {
  id: string;
  conversationId: string | null;
  messageId: string | null;
  stepIndex: number;
  toolName: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  status: "success" | "error";
  durationMs: number;
  createdAt: string;
}

export interface ConfirmationActionResponse {
  confirmation: {
    id: string;
    status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED";
    taskId: string;
    title: string;
    resolvedAt: string | null;
  };
  deletedTaskId?: string;
}

export async function fetchConversations(url: string): Promise<ConversationSummaryDto[]> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Could not load conversations.");
  }
  const data = (await response.json()) as { conversations: ConversationSummaryDto[] };
  return data.conversations;
}

export async function createConversationRequest(
  title?: string,
): Promise<ConversationSummaryDto> {
  const response = await fetch("/api/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(title ? { title } : {}),
  });
  if (!response.ok) {
    throw new Error("Could not create conversation.");
  }
  return (await response.json()) as ConversationSummaryDto;
}

export async function fetchConversationDetail(id: string): Promise<ConversationDetailResponse> {
  const response = await fetch(`/api/conversations/${id}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Could not load conversation history.");
  }
  return (await response.json()) as ConversationDetailResponse;
}

export async function renameConversationRequest(
  id: string,
  title: string,
): Promise<ConversationSummaryDto> {
  const response = await fetch(`/api/conversations/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  if (!response.ok) {
    throw new Error("Could not rename conversation.");
  }
  return (await response.json()) as ConversationSummaryDto;
}

export async function deleteConversationRequest(id: string): Promise<void> {
  const response = await fetch(`/api/conversations/${id}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    throw new Error("Could not delete conversation.");
  }
}

export async function fetchConversationTrace(id: string): Promise<ToolCallLogItem[]> {
  const response = await fetch(`/api/conversations/${id}/trace`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Could not load execution trace.");
  }
  const data = (await response.json()) as { trace: ToolCallLogItem[] };
  return data.trace;
}

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    if (body.error?.message) {
      return body.error.message;
    }
  } catch {
    // Ignore non-JSON error responses
  }
  return fallback;
}

export async function confirmPendingActionRequest(
  confirmationId: string,
): Promise<ConfirmationActionResponse> {
  const response = await fetch(`/api/confirmations/${confirmationId}/confirm`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, "Could not confirm deletion."));
  }
  return (await response.json()) as ConfirmationActionResponse;
}

export async function cancelPendingActionRequest(
  confirmationId: string,
): Promise<ConfirmationActionResponse> {
  const response = await fetch(`/api/confirmations/${confirmationId}/cancel`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, "Could not cancel deletion."));
  }
  return (await response.json()) as ConfirmationActionResponse;
}
