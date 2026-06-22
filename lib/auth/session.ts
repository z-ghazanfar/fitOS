import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

const cookieName = "fitness_session";
const sessionTtlSeconds = 60 * 60 * 24 * 14;

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters.");
  }
  return secret;
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", getSessionSecret()).update(payload).digest("base64url");
}

export function createSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      userId,
      exp: Math.floor(Date.now() / 1000) + sessionTtlSeconds,
    }),
  ).toString("base64url");

  return `${payload}.${sign(payload)}`;
}

export async function setSessionCookie(userId: string) {
  const cookieStore = await cookies();
  cookieStore.set(cookieName, createSessionToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: sessionTtlSeconds,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(cookieName);
}

export async function getSessionUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(cookieName)?.value;
  if (!token) {
    return null;
  }

  const [payload, signature] = token.split(".");
  if (!payload || !signature || sign(payload) !== signature) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId: string;
      exp: number;
    };

    if (!decoded.userId || decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
    if (!user || user.disabledAt) {
      return null;
    }

    return user;
  } catch {
    return null;
  }
}

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

export function hasCompletedOnboarding(user: { enabledModules: string[] }) {
  return user.enabledModules.includes("onboarding_complete");
}

export async function requireOnboardedUser() {
  const user = await requireUser();
  if (!hasCompletedOnboarding(user)) {
    redirect("/onboarding");
  }
  return user;
}

export async function requireOwner() {
  const user = await requireUser();
  if (user.role !== "owner") {
    redirect("/");
  }
  return user;
}
