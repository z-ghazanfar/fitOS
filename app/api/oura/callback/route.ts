import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, hasCompletedOnboarding } from "@/lib/auth/session";
import { exchangeOuraCode, syncOuraRecentDailyMetrics } from "@/lib/integrations/oura";

function safeReturnPath(value: string | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "";
  return value;
}

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieStore = await cookies();
  const expectedState = cookieStore.get("oura_oauth_state")?.value;
  const requestedReturn = safeReturnPath(cookieStore.get("oura_oauth_next")?.value);

  if (!code || !state || state !== expectedState) {
    return NextResponse.json({ error: "Invalid Oura OAuth callback." }, { status: 400 });
  }

  await exchangeOuraCode(user.id, code);
  await syncOuraRecentDailyMetrics(user.id, 180);
  cookieStore.delete("oura_oauth_state");
  cookieStore.delete("oura_oauth_next");
  return NextResponse.redirect(new URL(requestedReturn || (hasCompletedOnboarding(user) ? "/" : "/onboarding?phase=setup"), request.url));
}
