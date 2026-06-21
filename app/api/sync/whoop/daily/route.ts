import { NextResponse } from "next/server";
import { NextRequest } from "next/server";
import { IntegrationProvider } from "@prisma/client";
import { validateInternalRequest } from "@/lib/auth/api";
import { syncAllActiveUsers } from "@/lib/sync";

export async function POST(request: NextRequest) {
  const unauthorized = validateInternalRequest(request);
  if (unauthorized) return unauthorized;
  const result = await syncAllActiveUsers({ force: true, provider: IntegrationProvider.WHOOP });
  return NextResponse.json({ ok: true, result });
}
