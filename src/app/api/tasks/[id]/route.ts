import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/current-user";
import { handleRoute, parseJsonBody } from "@/lib/http";
import { taskService } from "@/services/task.service";
import type { UpdateTaskInput } from "@/validation/task.schema";

interface TaskRouteContext {
  params: Promise<{ id: string }>;
}

export const GET = handleRoute(async (_request, _ctx, routeContext: TaskRouteContext) => {
  const userId = getCurrentUserId();
  const { id } = await routeContext.params;
  const task = await taskService.getById(userId, id);
  return NextResponse.json(task, { status: 200 });
});

export const PATCH = handleRoute(async (request, _ctx, routeContext: TaskRouteContext) => {
  const userId = getCurrentUserId();
  const { id } = await routeContext.params;
  const body = (await parseJsonBody(request)) as UpdateTaskInput;
  const task = await taskService.update(userId, id, body);
  return NextResponse.json(task, { status: 200 });
});

export const DELETE = handleRoute(async (_request, _ctx, routeContext: TaskRouteContext) => {
  const userId = getCurrentUserId();
  const { id } = await routeContext.params;
  await taskService.delete(userId, id);
  return new NextResponse(null, { status: 204 });
});
