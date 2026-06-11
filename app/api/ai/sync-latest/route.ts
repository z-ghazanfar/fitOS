import { NextRequest, NextResponse } from "next/server";
import { requireAiActionSecret, requireApiUser } from "@/lib/auth/api";
import { syncConnectedSources } from "@/lib/sync";

export async function POST(request: NextRequest) {
  const unauthorized = requireAiActionSecret(request);
  if (unauthorized) return unauthorized;

  const user = await requireApiUser();
  const force = request.nextUrl.searchParams.get("force") === "1";
  const days = Number(request.nextUrl.searchParams.get("days") ?? 14);
  const result = await syncConnectedSources(user.id, {
    force,
    whoopDays: Number.isFinite(days) ? days : 14,
  });

  return NextResponse.json({ ok: true, result });
}
