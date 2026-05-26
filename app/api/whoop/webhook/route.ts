import { NextRequest, NextResponse } from "next/server";
import { IntegrationProvider } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyWhoopWebhookSignature } from "@/lib/integrations/whoop";

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const timestamp = request.headers.get("x-whoop-signature-timestamp");
  const signature = request.headers.get("x-whoop-signature");

  if (!verifyWhoopWebhookSignature(timestamp, rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  const event = JSON.parse(rawBody) as {
    user_id?: number;
    id?: string | number;
    type?: string;
    trace_id?: string;
  };
  const user = await prisma.user.findFirstOrThrow({ orderBy: { createdAt: "asc" } });

  await prisma.syncState.upsert({
    where: {
      userId_provider: {
        userId: user.id,
        provider: IntegrationProvider.WHOOP,
      },
    },
    update: {
      lastSyncedAt: new Date(),
      metadata: event as never,
    },
    create: {
      userId: user.id,
      provider: IntegrationProvider.WHOOP,
      lastSyncedAt: new Date(),
      metadata: event as never,
    },
  });

  return NextResponse.json({ ok: true });
}
