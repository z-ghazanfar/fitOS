import { NextRequest, NextResponse } from "next/server";
import { getAiProgression, normalizeWindow } from "@/lib/ai/context";
import { requireAiActionSecret, requireApiUser } from "@/lib/auth/api";

export async function GET(request: NextRequest) {
  const unauthorized = requireAiActionSecret(request);
  if (unauthorized) return unauthorized;

  const user = await requireApiUser();
  const windowDays = normalizeWindow(request.nextUrl.searchParams.get("window"), [30, 60, 90], 30);
  const progression = await getAiProgression(user.id, windowDays);
  return NextResponse.json({ ok: true, progression });
}
