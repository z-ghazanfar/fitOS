import { NextRequest, NextResponse } from "next/server";
import { verifyWhoopWebhookSignature } from "@/lib/integrations/whoop";
import { reconcileWhoopWebhookEvents, recordWhoopWebhookEvent } from "@/lib/whoop-webhooks";

type WhoopWebhookPayload = {
  user_id?: number;
  id?: string | number;
  type?: string;
  trace_id?: string;
};

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const timestamp = request.headers.get("x-whoop-signature-timestamp");
  const signature = request.headers.get("x-whoop-signature");

  if (!verifyWhoopWebhookSignature(timestamp, rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let payload: WhoopWebhookPayload;

  try {
    payload = JSON.parse(rawBody) as WhoopWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const { event, shouldReconcile, ignoredReason } = await recordWhoopWebhookEvent(payload);
  if (!event) {
    return NextResponse.json({ ok: true, status: "ignored", reason: ignoredReason }, { status: 202 });
  }

  let reconciliation: unknown = null;
  let reconciliationError: string | null = null;

  if (shouldReconcile) {
    try {
      reconciliation = await reconcileWhoopWebhookEvents(event.userId, { days: 14 });
    } catch (error) {
      reconciliationError = error instanceof Error ? error.message : "WHOOP reconciliation failed.";
    }
  }

  return NextResponse.json(
    {
      ok: true,
      eventId: event.id,
      status: event.status,
      reconciliation,
      reconciliationError,
    },
    { status: 202 },
  );
}
