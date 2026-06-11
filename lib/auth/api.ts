import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { timingSafeEqualText } from "@/lib/security/crypto";
import { getSessionUser } from "@/lib/auth/session";

export async function getFirstUser() {
  return prisma.user.findFirst({ orderBy: { createdAt: "asc" } });
}

export async function requireApiUser() {
  const user = await getFirstUser();
  if (!user) {
    throw new Error("No user has been seeded. Run npm run seed first.");
  }
  return user;
}

export async function requireRequestUser() {
  const user = await getSessionUser();
  if (!user) {
    return { user: null, response: NextResponse.json({ error: "Unauthorized." }, { status: 401 }) };
  }
  return { user, response: null };
}

export async function requireInternalRequestUser(request: NextRequest) {
  const sessionUser = await getSessionUser();
  if (sessionUser) {
    return { user: sessionUser, response: null };
  }

  const configured = [process.env.INTERNAL_API_SECRET, process.env.CRON_SECRET].filter(Boolean) as string[];
  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7) : "";
  const provided = request.headers.get("x-internal-secret") ?? bearer;
  if (!provided || !configured.some((secret) => timingSafeEqualText(provided, secret))) {
    return { user: null, response: NextResponse.json({ error: "Unauthorized." }, { status: 401 }) };
  }

  return { user: await requireApiUser(), response: null };
}

export function requireActionSecret(request: NextRequest): NextResponse | null {
  const configured = process.env.GPT_ACTION_SECRET;
  if (!configured) {
    return NextResponse.json({ error: "GPT_ACTION_SECRET is not configured." }, { status: 500 });
  }

  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7) : "";
  const provided = request.headers.get("x-action-secret") ?? bearer;
  if (!timingSafeEqualText(provided, configured)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return null;
}

export function requireAiActionSecret(request: NextRequest): NextResponse | null {
  const configured = process.env.FITOS_AI_ACTION_SECRET;
  if (!configured) {
    return NextResponse.json({ error: "FITOS_AI_ACTION_SECRET is not configured." }, { status: 500 });
  }

  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7) : "";
  const provided = request.headers.get("x-fitos-ai-secret") ?? bearer;
  if (!timingSafeEqualText(provided, configured)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return null;
}
