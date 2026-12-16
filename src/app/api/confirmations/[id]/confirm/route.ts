import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/current-user";
import { handleRoute } from "@/lib/http";
import { confirmationService } from "@/services/confirmation.service";

interface ConfirmationRouteContext {
  params: Promise<{ id: string }>;
}

export const POST = handleRoute(async (_request, _ctx, routeContext: ConfirmationRouteContext) => {
  const userId = getCurrentUserId();
  const { id } = await routeContext.params;
  const result = await confirmationService.confirm(userId, id);
  return NextResponse.json(result, { status: 200 });
});
