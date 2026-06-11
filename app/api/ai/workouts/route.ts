import { NextRequest, NextResponse } from "next/server";
import { getAiWorkouts, normalizeDays } from "@/lib/ai/context";
import { requireAiActionSecret, requireApiUser } from "@/lib/auth/api";

export async function GET(request: NextRequest) {
  const unauthorized = requireAiActionSecret(request);
  if (unauthorized) return unauthorized;

  const user = await requireApiUser();
  const days = normalizeDays(request.nextUrl.searchParams.get("days"), 90, 180);
  const workouts = await getAiWorkouts(user.id, days);
  return NextResponse.json({ ok: true, workouts });
}
