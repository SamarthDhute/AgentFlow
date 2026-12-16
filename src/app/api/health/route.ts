import { NextResponse } from "next/server";
import { handleRoute } from "@/lib/http";
import { healthService } from "@/services/health.service";

export const GET = handleRoute(async () => {
  const result = await healthService.check();
  const statusCode = result.status === "ok" ? 200 : 503;
  return NextResponse.json(result, { status: statusCode });
});
