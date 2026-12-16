import { NextResponse } from "next/server";
import { getCurrentUserId } from "@/lib/current-user";
import { handleRoute, parseJsonBody } from "@/lib/http";
import { taskService } from "@/services/task.service";
import type { CreateTaskInput, ListTasksQuery } from "@/validation/task.schema";

function readQueryParam(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key);
  if (value === null || value.trim() === "") {
    return undefined;
  }
  return value;
}

export const GET = handleRoute(async (request) => {
  const userId = getCurrentUserId();
  const params = new URL(request.url).searchParams;

  const query = {
    status: readQueryParam(params, "status"),
    priority: readQueryParam(params, "priority"),
    dueBefore: readQueryParam(params, "dueBefore"),
    dueAfter: readQueryParam(params, "dueAfter"),
    q: readQueryParam(params, "q"),
    sortBy: readQueryParam(params, "sortBy"),
    sortOrder: readQueryParam(params, "sortOrder"),
    limit: readQueryParam(params, "limit"),
  } as ListTasksQuery;

  const tasks = await taskService.list(userId, query);
  return NextResponse.json({ tasks }, { status: 200 });
});

export const POST = handleRoute(async (request) => {
  const userId = getCurrentUserId();
  const body = (await parseJsonBody(request)) as CreateTaskInput;
  const task = await taskService.create(userId, body);
  return NextResponse.json(task, { status: 201 });
});
