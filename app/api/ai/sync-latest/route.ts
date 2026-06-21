import { NextRequest, NextResponse } from "next/server";
import { requireOAuthActionUser } from "@/lib/auth/oauth";
import { syncConnectedSources } from "@/lib/sync";

export async function POST(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["sync:run"]);
  if (auth.response) return auth.response;

  const force = request.nextUrl.searchParams.get("force") === "1";
  const days = Number(request.nextUrl.searchParams.get("days") ?? 14);
  const result = await syncConnectedSources(auth.user.id, {
    force,
    whoopDays: Number.isFinite(days) ? days : 14,
  });

  return NextResponse.json({ ok: true, result });
}
