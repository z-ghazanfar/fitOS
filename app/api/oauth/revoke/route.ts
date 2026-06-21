import { NextRequest, NextResponse } from "next/server";
import {
  parseOAuthClientCredentials,
  revokeOAuthToken,
  validateOAuthClientSecret,
} from "@/lib/auth/oauth";

export async function POST(request: NextRequest) {
  const body = new URLSearchParams(await request.text());
  const { clientId, clientSecret } = parseOAuthClientCredentials(request, body);
  const client = await validateOAuthClientSecret(clientId, clientSecret);
  if (!client) {
    return NextResponse.json({ error: "invalid_client" }, { status: 401 });
  }

  const token = body.get("token");
  if (!token) {
    return NextResponse.json({ error: "invalid_request", error_description: "Missing token." }, { status: 400 });
  }

  await revokeOAuthToken(client.clientId, token);
  return new NextResponse(null, { status: 200 });
}
