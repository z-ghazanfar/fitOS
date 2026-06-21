import { NextRequest, NextResponse } from "next/server";
import {
  getValidOAuthClient,
  issueAuthorizationCode,
  normalizeScopes,
  validateRequestedScopes,
} from "@/lib/auth/oauth";
import { getSessionUser } from "@/lib/auth/session";
import { safeRedirectPath } from "@/lib/auth/redirect";

function redirectWithOAuthError(redirectUri: string, state: string | null, error: string, description?: string) {
  const target = new URL(redirectUri);
  target.searchParams.set("error", error);
  if (description) target.searchParams.set("error_description", description);
  if (state) target.searchParams.set("state", state);
  return NextResponse.redirect(target);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const clientId = params.get("client_id");
  const redirectUri = params.get("redirect_uri");
  const responseType = params.get("response_type");
  const state = params.get("state");

  const client = await getValidOAuthClient(clientId);
  if (!client || !redirectUri || !client.redirectUris.includes(redirectUri)) {
    return NextResponse.json({ error: "invalid_request", error_description: "Invalid OAuth client or redirect URI." }, { status: 400 });
  }

  if (responseType !== "code") {
    return redirectWithOAuthError(redirectUri, state, "unsupported_response_type", "FitOS only supports authorization code flow.");
  }

  if (!state) {
    return redirectWithOAuthError(redirectUri, state, "invalid_request", "Missing OAuth state.");
  }

  const requestedScopes = normalizeScopes(params.get("scope"), client.scopes);
  if (!validateRequestedScopes(client, requestedScopes)) {
    return redirectWithOAuthError(redirectUri, state, "invalid_scope", "Requested scopes are not allowed for this client.");
  }

  const user = await getSessionUser();
  if (!user) {
    const next = safeRedirectPath(`${request.nextUrl.pathname}${request.nextUrl.search}`);
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", next);
    return NextResponse.redirect(loginUrl);
  }

  const code = await issueAuthorizationCode({
    clientId: client.clientId,
    userId: user.id,
    redirectUri,
    scope: requestedScopes,
  });

  const target = new URL(redirectUri);
  target.searchParams.set("code", code);
  target.searchParams.set("state", state);
  return NextResponse.redirect(target);
}
