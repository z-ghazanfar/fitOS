import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { parseGoogleState, signInWithGoogleCode } from "@/lib/auth/google";

const stateCookie = "fitos_google_oauth_state";

function loginRedirect(request: NextRequest, params: Record<string, string>) {
  const url = new URL("/login", request.url);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return NextResponse.redirect(url);
}

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const state = request.nextUrl.searchParams.get("state") ?? "";
  const expectedState = cookieStore.get(stateCookie)?.value ?? "";
  cookieStore.delete(stateCookie);

  if (!state || !expectedState || state !== expectedState) {
    return loginRedirect(request, { error: "google_state" });
  }

  const parsedState = parseGoogleState(state);
  if (!parsedState) {
    return loginRedirect(request, { error: "google_state" });
  }

  const code = request.nextUrl.searchParams.get("code");
  if (!code) {
    return loginRedirect(request, { error: "google" });
  }

  try {
    const result = await signInWithGoogleCode(code);
    if (!result.ok) {
      return loginRedirect(request, { error: result.reason, next: parsedState.next });
    }
    return NextResponse.redirect(new URL(parsedState.next, request.url));
  } catch (error) {
    console.error("Google sign-in failed", error);
    return loginRedirect(request, { error: "google", next: parsedState.next });
  }
}
