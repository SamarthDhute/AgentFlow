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
