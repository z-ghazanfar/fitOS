import { NextResponse } from "next/server";
import { NextRequest } from "next/server";
import { requireInternalRequestUser } from "@/lib/auth/api";
import { generateRecommendations } from "@/lib/recommendations";

export async function POST(request: NextRequest) {
  const auth = await requireInternalRequestUser(request);
  if (auth.response) return auth.response;
  const user = auth.user;
  const result = await generateRecommendations(user.id);
  return NextResponse.json({ ok: true, result });
}
