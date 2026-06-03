import { NextRequest, NextResponse } from "next/server";
import { requireInternalRequestUser } from "@/lib/auth/api";
import { reconcilePendingWhoopWebhookEvents } from "@/lib/whoop-webhooks";

async function run(request: NextRequest) {
  const auth = await requireInternalRequestUser(request);
  if (auth.response) return auth.response;

  const days = Number(request.nextUrl.searchParams.get("days") ?? 14);
  const limit = Number(request.nextUrl.searchParams.get("limit") ?? 25);
  const maxAttempts = Number(request.nextUrl.searchParams.get("maxAttempts") ?? 3);
  const result = await reconcilePendingWhoopWebhookEvents({
    days: Number.isFinite(days) ? days : 14,
    limit: Number.isFinite(limit) ? limit : 25,
    maxAttempts: Number.isFinite(maxAttempts) ? maxAttempts : 3,
  });

  return NextResponse.json({ ok: true, result });
}

export async function GET(request: NextRequest) {
  return run(request);
}

export async function POST(request: NextRequest) {
  return run(request);
}
