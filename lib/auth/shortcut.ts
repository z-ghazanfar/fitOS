import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { User } from "@prisma/client";
import { hashOpaqueToken, hasScopes, OAuthScope, tokenPrefix } from "@/lib/auth/oauth";
import { prisma } from "@/lib/prisma";

type UserAuthResult = { user: User; response: null } | { user: null; response: NextResponse };

export function generateShortcutToken() {
  return `fitos_shortcut_${crypto.randomBytes(32).toString("base64url")}`;
}

export async function createShortcutToken(input: {
  userId: string;
  name: string;
  scopes?: OAuthScope[];
}) {
  const token = generateShortcutToken();
  const saved = await prisma.shortcutToken.create({
    data: {
      userId: input.userId,
      name: input.name,
      tokenHash: hashOpaqueToken(token),
      tokenPrefix: tokenPrefix(token),
      scopes: input.scopes?.length ? input.scopes : ["weight:write"],
    },
  });
  return { shortcutToken: saved, token };
}

export async function requireShortcutUser(request: NextRequest, requiredScopes: OAuthScope[]): Promise<UserAuthResult> {
  const provided = request.headers.get("x-health-sync-token") ?? request.headers.get("x-shortcut-token") ?? "";
  if (!provided) {
    return { user: null, response: NextResponse.json({ error: "Missing shortcut token." }, { status: 401 }) };
  }

  const token = await prisma.shortcutToken.findUnique({
    where: { tokenHash: hashOpaqueToken(provided) },
    include: { user: true },
  });

  if (!token || token.revokedAt || token.user.disabledAt) {
    return { user: null, response: NextResponse.json({ error: "Invalid shortcut token." }, { status: 401 }) };
  }

  if (!hasScopes(token.scopes, requiredScopes)) {
    return { user: null, response: NextResponse.json({ error: "Insufficient shortcut scope." }, { status: 403 }) };
  }

  await prisma.shortcutToken.update({
    where: { id: token.id },
    data: { lastUsedAt: new Date() },
  });

  return { user: token.user, response: null };
}
