import { NextRequest, NextResponse } from "next/server";
import { getAiRecoveryTraining, normalizeWindow } from "@/lib/ai/context";
import { requireOAuthActionUser } from "@/lib/auth/oauth";

export async function GET(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["coach:read"]);
  if (auth.response) return auth.response;

  const windowDays = normalizeWindow(request.nextUrl.searchParams.get("window"), [30, 90], 30);
  const context = await getAiRecoveryTraining(auth.user.id, windowDays);
  return NextResponse.json({ ok: true, context });
}
