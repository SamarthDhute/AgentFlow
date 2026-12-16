import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/current-user";
import { ValidationError } from "@/lib/errors";
import { handleRoute } from "@/lib/http";
import { conversationService } from "@/services/conversation.service";
import type { CreateConversationInput } from "@/validation/conversation.schema";

export const GET = handleRoute(async () => {
  const userId = getCurrentUserId();
  const conversations = await conversationService.list(userId);
  return NextResponse.json({ conversations }, { status: 200 });
});

export const POST = handleRoute(async (request) => {
  const userId = getCurrentUserId();
  const rawText = await request.text();
  let body: CreateConversationInput = {};
  if (rawText.trim()) {
    try {
      body = JSON.parse(rawText) as CreateConversationInput;
    } catch {
      throw new ValidationError("Request body must be valid JSON.");
    }
  }
  const conversation = await conversationService.create(userId, body);
  return NextResponse.json(conversation, { status: 201 });
});
