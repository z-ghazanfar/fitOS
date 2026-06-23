import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { saveHevyApiKey } from "@/lib/integrations/hevy";

export async function POST(request: NextRequest) {
  const user = await requireUser();
  const body = await request.json().catch(() => ({}));
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  if (!apiKey) {
    return NextResponse.json({ ok: false, error: "Hevy API key is required." }, { status: 400 });
  }

  await saveHevyApiKey(user.id, apiKey);
  return NextResponse.json({ ok: true });
}
