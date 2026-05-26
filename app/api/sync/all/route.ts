import { NextRequest, NextResponse } from "next/server";
import { requireInternalRequestUser, requireRequestUser } from "@/lib/auth/api";
import { syncConnectedSources } from "@/lib/sync";

async function run(request: NextRequest) {
  const auth = request.headers.get("x-internal-secret") || request.headers.get("authorization")
    ? await requireInternalRequestUser(request)
    : await requireRequestUser();
  if (auth.response) return auth.response;

  const force = request.nextUrl.searchParams.get("force") === "1";
  const days = Number(request.nextUrl.searchParams.get("days") ?? 14);
  const result = await syncConnectedSources(auth.user.id, {
    force,
    whoopDays: Number.isFinite(days) ? days : 14,
  });

  return NextResponse.json({ ok: true, result });
}

export async function GET(request: NextRequest) {
  return run(request);
}

export async function POST(request: NextRequest) {
  return run(request);
}
