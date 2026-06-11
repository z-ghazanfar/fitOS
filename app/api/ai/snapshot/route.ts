import { NextRequest, NextResponse } from "next/server";
import { requireAiActionSecret, requireApiUser } from "@/lib/auth/api";
import { getAiSnapshot } from "@/lib/ai/context";

export async function GET(request: NextRequest) {
  const unauthorized = requireAiActionSecret(request);
  if (unauthorized) return unauthorized;

  const user = await requireApiUser();
  const snapshot = await getAiSnapshot(user.id);
  return NextResponse.json({ ok: true, snapshot });
}
