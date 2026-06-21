import { NextRequest, NextResponse } from "next/server";
import { requireOAuthActionUser } from "@/lib/auth/oauth";
import { getAiSnapshot } from "@/lib/ai/context";

export async function GET(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["coach:read"]);
  if (auth.response) return auth.response;

  const snapshot = await getAiSnapshot(auth.user.id);
  return NextResponse.json({ ok: true, snapshot });
}
