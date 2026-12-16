import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/current-user";
import { handleRoute } from "@/lib/http";
import { conversationService } from "@/services/conversation.service";

interface TraceRouteContext {
  params: Promise<{ id: string }>;
}

export const GET = handleRoute(async (_request, _ctx, routeContext: TraceRouteContext) => {
  const userId = getCurrentUserId();
  const { id } = await routeContext.params;
  const trace = await conversationService.getTrace(userId, id);
  return NextResponse.json({ trace }, { status: 200 });
});
