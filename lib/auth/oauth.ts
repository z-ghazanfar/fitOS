import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { OAuthClient, User } from "@prisma/client";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { prisma } from "@/lib/prisma";

export const oauthScopes = [
  "nutrition:read",
  "nutrition:write",
  "weight:write",
  "coach:read",
  "coach:write",
  "sync:run",
] as const;

export type OAuthScope = (typeof oauthScopes)[number];
type UserAuthResult = { user: User; response: null } | { user: null; response: NextResponse };

const accessTokenTtlSeconds = 15 * 60;
const refreshTokenTtlSeconds = 60 * 60 * 24 * 30;
const authorizationCodeTtlSeconds = 5 * 60;

function randomToken(prefix: string) {
  return `${prefix}_${crypto.randomBytes(32).toString("base64url")}`;
}

export function hashOpaqueToken(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function tokenPrefix(value: string) {
  return value.slice(0, 14);
}

function expiresIn(seconds: number) {
  return new Date(Date.now() + seconds * 1000);
}

function scopesFromString(value: string | null | undefined) {
  return (value ?? "")
    .split(/\s+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

export function normalizeScopes(value: string | null | undefined, fallback: string[]) {
  const requested = scopesFromString(value);
  return requested.length ? requested : fallback;
}

export function hasScopes(granted: string[], required: string[]) {
  const grantedSet = new Set(granted);
  return required.every((scope) => grantedSet.has(scope));
}

export function validateRequestedScopes(client: Pick<OAuthClient, "scopes">, requested: string[]) {
  if (!requested.length) return false;
  const known = new Set(oauthScopes);
  return requested.every((scope) => known.has(scope as OAuthScope)) && hasScopes(client.scopes, requested);
}

export async function getValidOAuthClient(clientId: string | null | undefined) {
  if (!clientId) return null;
  return prisma.oAuthClient.findFirst({
    where: {
      clientId,
      revokedAt: null,
    },
  });
}

export async function createOAuthClient(input: {
  name: string;
  redirectUris: string[];
  scopes?: string[];
}) {
  const clientId = `fitos_${crypto.randomBytes(18).toString("base64url")}`;
  const clientSecret = `fitos_secret_${crypto.randomBytes(32).toString("base64url")}`;
  const scopes = input.scopes?.length ? input.scopes : [...oauthScopes];

  const client = await prisma.oAuthClient.create({
    data: {
      clientId,
      clientSecretHash: await hashPassword(clientSecret),
      name: input.name,
      redirectUris: input.redirectUris,
      scopes,
    },
  });

  return { client, clientSecret };
}

export async function rotateOAuthClientSecret(clientId: string) {
  const clientSecret = `fitos_secret_${crypto.randomBytes(32).toString("base64url")}`;
  const client = await prisma.oAuthClient.update({
    where: { clientId },
    data: { clientSecretHash: await hashPassword(clientSecret) },
  });
  return { client, clientSecret };
}

export async function issueAuthorizationCode(input: {
  clientId: string;
  userId: string;
  redirectUri: string;
  scope: string[];
}) {
  const code = randomToken("fitos_code");
  await prisma.oAuthAuthorizationCode.create({
    data: {
      codeHash: hashOpaqueToken(code),
      clientId: input.clientId,
      userId: input.userId,
      redirectUri: input.redirectUri,
      scope: input.scope,
      expiresAt: expiresIn(authorizationCodeTtlSeconds),
    },
  });
  return code;
}

async function issueTokenPair(input: {
  clientId: string;
  userId: string;
  scope: string[];
  rotatedFromId?: string;
}) {
  const accessToken = randomToken("fitos_at");
  const refreshToken = randomToken("fitos_rt");

  await prisma.$transaction([
    prisma.oAuthAccessToken.create({
      data: {
        tokenHash: hashOpaqueToken(accessToken),
        clientId: input.clientId,
        userId: input.userId,
        scope: input.scope,
        expiresAt: expiresIn(accessTokenTtlSeconds),
      },
    }),
    prisma.oAuthRefreshToken.create({
      data: {
        tokenHash: hashOpaqueToken(refreshToken),
        clientId: input.clientId,
        userId: input.userId,
        scope: input.scope,
        expiresAt: expiresIn(refreshTokenTtlSeconds),
        rotatedFromId: input.rotatedFromId,
      },
    }),
  ]);

  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: accessTokenTtlSeconds,
    refresh_token: refreshToken,
    scope: input.scope.join(" "),
  };
}

export async function exchangeAuthorizationCode(input: {
  clientId: string;
  code: string;
  redirectUri: string;
}) {
  const now = new Date();
  const codeHash = hashOpaqueToken(input.code);
  const authorizationCode = await prisma.oAuthAuthorizationCode.findUnique({
    where: { codeHash },
    include: { user: true },
  });

  if (
    !authorizationCode ||
    authorizationCode.clientId !== input.clientId ||
    authorizationCode.redirectUri !== input.redirectUri ||
    authorizationCode.consumedAt ||
    authorizationCode.expiresAt <= now ||
    authorizationCode.user.disabledAt
  ) {
    return null;
  }

  const consumed = await prisma.oAuthAuthorizationCode.updateMany({
    where: { id: authorizationCode.id, consumedAt: null },
    data: { consumedAt: now },
  });
  if (consumed.count !== 1) {
    return null;
  }

  return issueTokenPair({
    clientId: authorizationCode.clientId,
    userId: authorizationCode.userId,
    scope: authorizationCode.scope,
  });
}

export async function rotateRefreshToken(input: {
  clientId: string;
  refreshToken: string;
}) {
  const now = new Date();
  const token = await prisma.oAuthRefreshToken.findUnique({
    where: { tokenHash: hashOpaqueToken(input.refreshToken) },
    include: { user: true },
  });

  if (
    !token ||
    token.clientId !== input.clientId ||
    token.revokedAt ||
    token.expiresAt <= now ||
    token.user.disabledAt
  ) {
    return null;
  }

  const rotated = await prisma.oAuthRefreshToken.updateMany({
    where: { id: token.id, revokedAt: null },
    data: { revokedAt: now, lastUsedAt: now },
  });
  if (rotated.count !== 1) {
    return null;
  }

  return issueTokenPair({
    clientId: token.clientId,
    userId: token.userId,
    scope: token.scope,
    rotatedFromId: token.id,
  });
}

export async function revokeOAuthToken(clientId: string, rawToken: string) {
  const tokenHash = hashOpaqueToken(rawToken);
  const now = new Date();
  const [access, refresh] = await prisma.$transaction([
    prisma.oAuthAccessToken.updateMany({
      where: { clientId, tokenHash, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.oAuthRefreshToken.updateMany({
      where: { clientId, tokenHash, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
  return access.count + refresh.count;
}

export function parseOAuthClientCredentials(request: NextRequest, body: URLSearchParams) {
  const authorization = request.headers.get("authorization") ?? "";
  if (authorization.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = Buffer.from(authorization.slice(6), "base64").toString("utf8");
      const splitAt = decoded.indexOf(":");
      if (splitAt >= 0) {
        return {
          clientId: decoded.slice(0, splitAt),
          clientSecret: decoded.slice(splitAt + 1),
        };
      }
    } catch {
      return { clientId: "", clientSecret: "" };
    }
  }

  return {
    clientId: body.get("client_id") ?? "",
    clientSecret: body.get("client_secret") ?? "",
  };
}

export async function validateOAuthClientSecret(clientId: string, clientSecret: string) {
  const client = await getValidOAuthClient(clientId);
  if (!client || !clientSecret || !(await verifyPassword(clientSecret, client.clientSecretHash))) {
    return null;
  }
  return client;
}

export async function requireOAuthActionUser(request: NextRequest, requiredScopes: OAuthScope[]): Promise<UserAuthResult> {
  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
  if (!bearer) {
    return { user: null, response: NextResponse.json({ error: "Missing OAuth bearer token." }, { status: 401 }) };
  }

  const now = new Date();
  const accessToken = await prisma.oAuthAccessToken.findUnique({
    where: { tokenHash: hashOpaqueToken(bearer) },
    include: { user: true, client: true },
  });

  if (
    !accessToken ||
    accessToken.revokedAt ||
    accessToken.expiresAt <= now ||
    accessToken.client.revokedAt ||
    accessToken.user.disabledAt
  ) {
    return { user: null, response: NextResponse.json({ error: "Invalid or expired OAuth token." }, { status: 401 }) };
  }

  if (!hasScopes(accessToken.scope, requiredScopes)) {
    return { user: null, response: NextResponse.json({ error: "Insufficient OAuth scope." }, { status: 403 }) };
  }

  await prisma.oAuthAccessToken.update({
    where: { id: accessToken.id },
    data: { lastUsedAt: now },
  });

  return { user: accessToken.user, response: null };
}
