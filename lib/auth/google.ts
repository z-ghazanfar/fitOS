import crypto from "node:crypto";
import { safeRedirectPath } from "@/lib/auth/redirect";
import { setSessionCookie } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

const provider = "google";
const stateTtlSeconds = 10 * 60;

type GoogleTokenResponse = {
  access_token?: string;
  expires_in?: number;
  id_token?: string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
};

type GoogleTokenInfo = {
  aud?: string;
  sub?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  picture?: string;
  exp?: string;
  error?: string;
  error_description?: string;
};

function appBaseUrl() {
  return process.env.APP_BASE_URL ?? "http://localhost:3000";
}

function googleClientId() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error("GOOGLE_CLIENT_ID is required for Google sign-in.");
  return clientId;
}

function googleClientSecret() {
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientSecret) throw new Error("GOOGLE_CLIENT_SECRET is required for Google sign-in.");
  return clientSecret;
}

function stateSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters.");
  }
  return secret;
}

function sign(value: string) {
  return crypto.createHmac("sha256", stateSecret()).update(value).digest("base64url");
}

export function googleRedirectUri() {
  return `${appBaseUrl()}/api/auth/google/callback`;
}

export function createGoogleState(nextValue: unknown) {
  const payload = Buffer.from(
    JSON.stringify({
      nonce: crypto.randomBytes(18).toString("base64url"),
      next: safeRedirectPath(nextValue, "/"),
      exp: Math.floor(Date.now() / 1000) + stateTtlSeconds,
    }),
  ).toString("base64url");

  return `${payload}.${sign(payload)}`;
}

export function parseGoogleState(state: string) {
  const [payload, signature] = state.split(".");
  if (!payload || !signature || sign(payload) !== signature) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      nonce: string;
      next: string;
      exp: number;
    };
    if (!parsed.nonce || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      nonce: parsed.nonce,
      next: safeRedirectPath(parsed.next, "/"),
    };
  } catch {
    return null;
  }
}

export function googleAuthorizeUrl(state: string) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", googleClientId());
  url.searchParams.set("redirect_uri", googleRedirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return url;
}

async function exchangeGoogleCode(code: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: googleClientId(),
      client_secret: googleClientSecret(),
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
    }),
  });

  const body = (await response.json()) as GoogleTokenResponse;
  if (!response.ok || !body.id_token) {
    throw new Error(body.error_description ?? body.error ?? "Google token exchange failed.");
  }

  return body.id_token;
}

async function verifyGoogleIdToken(idToken: string) {
  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  const tokenInfo = (await response.json()) as GoogleTokenInfo;
  const emailVerified = tokenInfo.email_verified === true || tokenInfo.email_verified === "true";

  if (
    !response.ok ||
    tokenInfo.aud !== googleClientId() ||
    !tokenInfo.sub ||
    !tokenInfo.email ||
    !emailVerified
  ) {
    throw new Error(tokenInfo.error_description ?? tokenInfo.error ?? "Google account could not be verified.");
  }

  return {
    providerAccountId: tokenInfo.sub,
    email: tokenInfo.email.toLowerCase(),
    name: tokenInfo.name ?? null,
  };
}

export async function signInWithGoogleCode(code: string) {
  const idToken = await exchangeGoogleCode(code);
  const googleUser = await verifyGoogleIdToken(idToken);

  const linkedAccount = await prisma.authAccount.findUnique({
    where: {
      provider_providerAccountId: {
        provider,
        providerAccountId: googleUser.providerAccountId,
      },
    },
    include: { user: true },
  });

  if (linkedAccount) {
    if (linkedAccount.user.disabledAt) {
      return { ok: false as const, reason: "disabled" };
    }
    await setSessionCookie(linkedAccount.userId);
    return { ok: true as const };
  }

  const existingUser = await prisma.user.findUnique({ where: { email: googleUser.email } });
  if (existingUser) {
    if (existingUser.disabledAt) {
      return { ok: false as const, reason: "disabled" };
    }
    await prisma.authAccount.create({
      data: {
        userId: existingUser.id,
        provider,
        providerAccountId: googleUser.providerAccountId,
        email: googleUser.email,
      },
    });
    await setSessionCookie(existingUser.id);
    return { ok: true as const };
  }

  if (process.env.ALLOW_PUBLIC_SIGNUPS !== "true") {
    return { ok: false as const, reason: "invite_required" };
  }

  const user = await prisma.user.create({
    data: {
      email: googleUser.email,
      displayName: googleUser.name,
      role: "member",
      passwordHash: null,
      authAccounts: {
        create: {
          provider,
          providerAccountId: googleUser.providerAccountId,
          email: googleUser.email,
        },
      },
    },
  });

  await setSessionCookie(user.id);
  return { ok: true as const };
}
