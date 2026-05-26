import { NextResponse } from "next/server";
import { NextRequest } from "next/server";
import { requireInternalRequestUser } from "@/lib/auth/api";
import { syncWhoopBodyMeasurement, syncWhoopRecentDailyMetrics } from "@/lib/integrations/whoop";

export async function POST(request: NextRequest) {
  const auth = await requireInternalRequestUser(request);
  if (auth.response) return auth.response;
  const user = auth.user;
  const body = await syncWhoopBodyMeasurement(user.id);
  const metrics = await syncWhoopRecentDailyMetrics(user.id);
  return NextResponse.json({ ok: true, body, metrics });
}
