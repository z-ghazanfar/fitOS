import { NextRequest, NextResponse } from "next/server";
import {
  exchangeAuthorizationCode,
  parseOAuthClientCredentials,
  rotateRefreshToken,
  validateOAuthClientSecret,
} from "@/lib/auth/oauth";

function oauthError(error: string, description: string, status = 400) {
  return NextResponse.json({ error, error_description: description }, { status });
}

export async function POST(request: NextRequest) {
  const body = new URLSearchParams(await request.text());
  const { clientId, clientSecret } = parseOAuthClientCredentials(request, body);
  const client = await validateOAuthClientSecret(clientId, clientSecret);
  if (!client) {
    return oauthError("invalid_client", "Invalid OAuth client credentials.", 401);
  }

  const grantType = body.get("grant_type");
  if (grantType === "authorization_code") {
    const code = body.get("code");
    const redirectUri = body.get("redirect_uri");
    if (!code || !redirectUri) {
      return oauthError("invalid_request", "Missing authorization code or redirect URI.");
    }

    const tokenResponse = await exchangeAuthorizationCode({
      clientId: client.clientId,
      code,
      redirectUri,
    });

    if (!tokenResponse) {
      return oauthError("invalid_grant", "Invalid, expired, or consumed authorization code.");
    }

    return NextResponse.json(tokenResponse);
  }

  if (grantType === "refresh_token") {
    const refreshToken = body.get("refresh_token");
    if (!refreshToken) {
      return oauthError("invalid_request", "Missing refresh token.");
    }

    const tokenResponse = await rotateRefreshToken({
      clientId: client.clientId,
      refreshToken,
    });

    if (!tokenResponse) {
      return oauthError("invalid_grant", "Invalid, expired, or revoked refresh token.");
    }

    return NextResponse.json(tokenResponse);
  }

  return oauthError("unsupported_grant_type", "FitOS supports authorization_code and refresh_token grants.");
}
