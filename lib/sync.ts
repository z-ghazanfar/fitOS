import { IntegrationProvider } from "@prisma/client";
import { syncHevyEvents } from "@/lib/integrations/hevy";
import { syncWhoopBodyMeasurement, syncWhoopRecentDailyMetrics } from "@/lib/integrations/whoop";
import { prisma } from "@/lib/prisma";
import { generateRecommendations } from "@/lib/recommendations";

const staleAfterMs = 15 * 60 * 1000;

async function isFresh(userId: string) {
  const states = await prisma.syncState.findMany({ where: { userId } });
  if (!states.length) return false;
  return states.every((state) => state.lastSyncedAt && Date.now() - state.lastSyncedAt.getTime() < staleAfterMs);
}

export async function syncConnectedSources(userId: string, options: { force?: boolean; whoopDays?: number } = {}) {
  if (!options.force && (await isFresh(userId))) {
    return { skipped: true, reason: "Recently synced." };
  }

  const integrations = await prisma.integrationToken.findMany({ where: { userId } });
  const connected = new Set(integrations.map((integration) => integration.provider));
  const result: Record<string, unknown> = { skipped: false };

  if (connected.has(IntegrationProvider.HEVY)) {
    try {
      result.hevy = await syncHevyEvents(userId);
      result.recommendations = await generateRecommendations(userId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Hevy sync failed.";
      console.error("[sync] Hevy sync failed", { userId, message });
      result.hevyError = message;
    }
  }

  if (connected.has(IntegrationProvider.WHOOP)) {
    try {
      result.whoopBody = await syncWhoopBodyMeasurement(userId);
      result.whoopMetrics = await syncWhoopRecentDailyMetrics(userId, options.whoopDays ?? 14);
      await prisma.syncState.upsert({
        where: { userId_provider: { userId, provider: IntegrationProvider.WHOOP } },
        update: { lastSyncedAt: new Date(), cursor: new Date().toISOString() },
        create: {
          userId,
          provider: IntegrationProvider.WHOOP,
          lastSyncedAt: new Date(),
          cursor: new Date().toISOString(),
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "WHOOP sync failed.";
      console.error("[sync] WHOOP sync failed", { userId, message });
      result.whoopError = message;
    }
  }

  return result;
}
