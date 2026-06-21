import { NextRequest, NextResponse } from "next/server";
import { getAiWorkouts, normalizeDays } from "@/lib/ai/context";
import { requireOAuthActionUser } from "@/lib/auth/oauth";

export async function GET(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["coach:read"]);
  if (auth.response) return auth.response;

  const days = normalizeDays(request.nextUrl.searchParams.get("days"), 90, 180);
  const workouts = await getAiWorkouts(auth.user.id, days);
  return NextResponse.json({ ok: true, workouts });
}
