import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/current-user";
import { handleRoute, parseJsonBody } from "@/lib/http";
import { conversationService } from "@/services/conversation.service";
import type { RenameConversationInput } from "@/validation/conversation.schema";

interface ConversationRouteContext {
  params: Promise<{ id: string }>;
}

export const GET = handleRoute(async (_request, _ctx, routeContext: ConversationRouteContext) => {
  const userId = getCurrentUserId();
  const { id } = await routeContext.params;
  const detail = await conversationService.getWithMessages(userId, id);
  return NextResponse.json(detail, { status: 200 });
});

export const PATCH = handleRoute(async (request, _ctx, routeContext: ConversationRouteContext) => {
  const userId = getCurrentUserId();
  const { id } = await routeContext.params;
  const body = (await parseJsonBody(request)) as RenameConversationInput;
  const updated = await conversationService.rename(userId, id, body);
  return NextResponse.json(updated, { status: 200 });
});

export const DELETE = handleRoute(async (_request, _ctx, routeContext: ConversationRouteContext) => {
  const userId = getCurrentUserId();
  const { id } = await routeContext.params;
  await conversationService.delete(userId, id);
  return new NextResponse(null, { status: 204 });
});
