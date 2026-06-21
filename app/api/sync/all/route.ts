import { NextRequest, NextResponse } from "next/server";
import { requireInternalOrRequestUser } from "@/lib/auth/api";
import { syncAllActiveUsers, syncConnectedSources } from "@/lib/sync";

async function run(request: NextRequest) {
  const auth = await requireInternalOrRequestUser(request);
  if (auth.response) return auth.response;

  const force = request.nextUrl.searchParams.get("force") === "1";
  const days = Number(request.nextUrl.searchParams.get("days") ?? 14);
  const options = {
    force,
    whoopDays: Number.isFinite(days) ? days : 14,
  };
  const result = auth.isInternal
    ? await syncAllActiveUsers(options)
    : await syncConnectedSources(auth.user.id, options);

  return NextResponse.json({ ok: true, result });
}

export async function GET(request: NextRequest) {
  return run(request);
}

export async function POST(request: NextRequest) {
  return run(request);
}
