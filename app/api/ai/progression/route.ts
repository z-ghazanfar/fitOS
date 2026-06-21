import { NextRequest, NextResponse } from "next/server";
import { getAiProgression, normalizeWindow } from "@/lib/ai/context";
import { requireOAuthActionUser } from "@/lib/auth/oauth";

export async function GET(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["coach:read"]);
  if (auth.response) return auth.response;

  const windowDays = normalizeWindow(request.nextUrl.searchParams.get("window"), [30, 60, 90], 30);
  const progression = await getAiProgression(auth.user.id, windowDays);
  return NextResponse.json({ ok: true, progression });
}
