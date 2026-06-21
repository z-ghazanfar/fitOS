import { IntegrationProvider } from "@prisma/client";
import { syncWhoopBodyMeasurement, syncWhoopRecentDailyMetrics } from "@/lib/integrations/whoop";
import { prisma } from "@/lib/prisma";

const supportedEventTypes = new Set([
  "workout.updated",
  "workout.deleted",
  "sleep.updated",
  "sleep.deleted",
  "recovery.updated",
  "recovery.deleted",
]);

type WhoopWebhookPayload = {
  user_id?: number;
  id?: string | number;
  type?: string;
  trace_id?: string;
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "WHOOP reconciliation failed.";
}

async function getWhoopUserId(whoopUserId?: number) {
  if (whoopUserId == null) return null;
  const integration = await prisma.integrationToken.findFirst({
    where: {
      provider: IntegrationProvider.WHOOP,
      externalAccountId: String(whoopUserId),
      user: { disabledAt: null },
    },
    select: { userId: true },
  });
  return integration?.userId ?? null;
}

export async function recordWhoopWebhookEvent(payload: WhoopWebhookPayload) {
  const eventType = payload.type;
  const externalId = payload.id == null ? "" : String(payload.id);
  const traceId = payload.trace_id || null;

  if (!eventType || !externalId) {
    throw new Error("WHOOP webhook payload must include type and id.");
  }

  const userId = await getWhoopUserId(payload.user_id);
  if (!userId) {
    console.warn("[whoop] Ignored webhook for unknown WHOOP user", {
      whoopUserId: payload.user_id,
      eventType,
      externalId,
      traceId,
    });
    return { event: null, shouldReconcile: false, ignoredReason: "Unknown WHOOP user." };
  }

  const status = supportedEventTypes.has(eventType) ? "pending" : "ignored";

  if (traceId) {
    const existing = await prisma.whoopWebhookEvent.findUnique({ where: { traceId } });
    if (existing) {
      if (existing.status === "processed" || existing.status === "ignored") {
        return { event: existing, shouldReconcile: false };
      }

      const event = await prisma.whoopWebhookEvent.update({
        where: { traceId },
        data: {
          userId,
          whoopUserId: payload.user_id == null ? null : String(payload.user_id),
          eventType,
          externalId,
          payload: payload as never,
          status,
          error: null,
        },
      });
      return { event, shouldReconcile: status === "pending" };
    }
  }

  const event = await prisma.whoopWebhookEvent.create({
    data: {
      userId,
      whoopUserId: payload.user_id == null ? null : String(payload.user_id),
      traceId,
      eventType,
      externalId,
      payload: payload as never,
      status,
    },
  });

  return { event, shouldReconcile: status === "pending" };
}

export async function reconcileWhoopWebhookEvents(
  userId: string,
  options: { days?: number; limit?: number; maxAttempts?: number } = {},
) {
  const days = options.days ?? 14;
  const limit = options.limit ?? 25;
  const maxAttempts = options.maxAttempts ?? 3;
  const staleProcessingBefore = new Date(Date.now() - 10 * 60 * 1000);

  const events = await prisma.whoopWebhookEvent.findMany({
    where: {
      userId,
      OR: [
        { status: "pending" },
        { status: "failed", attempts: { lt: maxAttempts } },
        { status: "processing", updatedAt: { lt: staleProcessingBefore }, attempts: { lt: maxAttempts } },
      ],
    },
    orderBy: { receivedAt: "asc" },
    take: limit,
  });

  if (!events.length) {
    return { skipped: true, processed: 0 };
  }

  const eventIds = events.map((event) => event.id);
  await prisma.whoopWebhookEvent.updateMany({
    where: { id: { in: eventIds } },
    data: {
      status: "processing",
      attempts: { increment: 1 },
      error: null,
    },
  });

  try {
    const body = await syncWhoopBodyMeasurement(userId);
    const metrics = await syncWhoopRecentDailyMetrics(userId, days, { replaceWindow: true });
    const syncedAt = new Date();

    await prisma.syncState.upsert({
      where: { userId_provider: { userId, provider: IntegrationProvider.WHOOP } },
      update: {
        lastSyncedAt: syncedAt,
        cursor: syncedAt.toISOString(),
        metadata: {
          source: "whoop_webhook_reconciliation",
          eventIds,
          eventTypes: [...new Set(events.map((event) => event.eventType))],
          days,
        } as never,
      },
      create: {
        userId,
        provider: IntegrationProvider.WHOOP,
        lastSyncedAt: syncedAt,
        cursor: syncedAt.toISOString(),
        metadata: {
          source: "whoop_webhook_reconciliation",
          eventIds,
          eventTypes: [...new Set(events.map((event) => event.eventType))],
          days,
        } as never,
      },
    });

    await prisma.whoopWebhookEvent.updateMany({
      where: { id: { in: eventIds } },
      data: {
        status: "processed",
        processedAt: syncedAt,
        error: null,
      },
    });

    return {
      skipped: false,
      processed: events.length,
      eventTypes: [...new Set(events.map((event) => event.eventType))],
      body,
      metrics,
    };
  } catch (error) {
    const message = errorMessage(error);
    await prisma.whoopWebhookEvent.updateMany({
      where: { id: { in: eventIds } },
      data: {
        status: "failed",
        error: message,
      },
    });
    console.error("[whoop] Webhook reconciliation failed", { userId, eventIds, message });
    throw error;
  }
}

export async function reconcilePendingWhoopWebhookEvents(options: { days?: number; limit?: number; maxAttempts?: number } = {}) {
  const integrations = await prisma.integrationToken.findMany({
    where: { provider: IntegrationProvider.WHOOP },
    select: { userId: true },
  });

  const userIds = integrations.map((integration) => integration.userId);

  const results = [];
  for (const userId of userIds) {
    results.push({ userId, ...(await reconcileWhoopWebhookEvents(userId, options)) });
  }

  return results;
}
