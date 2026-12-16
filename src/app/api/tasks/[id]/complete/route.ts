import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/current-user";
import { handleRoute } from "@/lib/http";
import { taskService } from "@/services/task.service";

interface CompleteRouteContext {
  params: Promise<{ id: string }>;
}

export const POST = handleRoute(async (_request, _ctx, routeContext: CompleteRouteContext) => {
  const userId = getCurrentUserId();
  const { id } = await routeContext.params;
  const task = await taskService.complete(userId, id);
  return NextResponse.json(task, { status: 200 });
});
