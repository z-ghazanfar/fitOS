import { NextRequest, NextResponse } from "next/server";
import { User } from "@prisma/client";
import { timingSafeEqualText } from "@/lib/security/crypto";
import { getSessionUser } from "@/lib/auth/session";

type UserAuthResult = { user: User; response: null } | { user: null; response: NextResponse };
type InternalOrUserAuthResult =
  | { user: null; isInternal: true; response: null }
  | { user: User; isInternal: false; response: null }
  | { user: null; isInternal: false; response: NextResponse }
  | { user: null; isInternal: true; response: NextResponse };

export async function requireRequestUser(): Promise<UserAuthResult> {
  const user = await getSessionUser();
  if (!user) {
    return { user: null, response: NextResponse.json({ error: "Unauthorized." }, { status: 401 }) };
  }
  return { user, response: null };
}

export function validateInternalRequest(request: NextRequest) {
  const configured = [process.env.INTERNAL_API_SECRET, process.env.CRON_SECRET].filter(Boolean) as string[];
  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7) : "";
  const provided = request.headers.get("x-internal-secret") ?? bearer;
  if (!provided || !configured.some((secret) => timingSafeEqualText(provided, secret))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return null;
}

export async function requireInternalOrRequestUser(request: NextRequest): Promise<InternalOrUserAuthResult> {
  const authorization = request.headers.get("authorization") ?? "";
  const hasInternalAuth = Boolean(request.headers.get("x-internal-secret")) || authorization.toLowerCase().startsWith("bearer ");
  if (hasInternalAuth) {
    const response = validateInternalRequest(request);
    if (response) {
      return { user: null, isInternal: true, response };
    }
    return { user: null, isInternal: true, response: null };
  }

  const requestUser = await requireRequestUser();
  if (requestUser.response) {
    return { user: null, isInternal: false, response: requestUser.response };
  }
  return { user: requestUser.user, isInternal: false, response: null };
}
