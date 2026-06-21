import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createGoogleState, googleAuthorizeUrl } from "@/lib/auth/google";
import { safeRedirectPath } from "@/lib/auth/redirect";

const stateCookie = "fitos_google_oauth_state";

export async function GET(request: NextRequest) {
  const next = safeRedirectPath(request.nextUrl.searchParams.get("next"), "/");
  const state = createGoogleState(next);
  const cookieStore = await cookies();

  cookieStore.set(stateCookie, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 10 * 60,
  });

  return NextResponse.redirect(googleAuthorizeUrl(state));
}
