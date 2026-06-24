import { IntegrationProvider } from "@prisma/client";
import { syncHevyEvents } from "@/lib/integrations/hevy";
import { syncOuraAccountIdentity, syncOuraRecentDailyMetrics } from "@/lib/integrations/oura";
import { syncWhoopAccountIdentity, syncWhoopBodyMeasurement, syncWhoopRecentDailyMetrics } from "@/lib/integrations/whoop";
import { prisma } from "@/lib/prisma";
import { generateRecommendations } from "@/lib/recommendations";

const staleAfterMs = 15 * 60 * 1000;

async function isFresh(userId: string) {
  const states = await prisma.syncState.findMany({ where: { userId } });
  if (!states.length) return false;
  return states.every((state) => state.lastSyncedAt && Date.now() - state.lastSyncedAt.getTime() < staleAfterMs);
}

export async function syncConnectedSources(userId: string, options: { force?: boolean; whoopDays?: number; provider?: IntegrationProvider } = {}) {
  if (!options.force && (await isFresh(userId))) {
    return { skipped: true, reason: "Recently synced." };
  }

  const integrations = await prisma.integrationToken.findMany({ where: { userId } });
  const connected = new Set(integrations.map((integration) => integration.provider));
  const result: Record<string, unknown> = { skipped: false };

  if ((!options.provider || options.provider === IntegrationProvider.HEVY) && connected.has(IntegrationProvider.HEVY)) {
    try {
      result.hevy = await syncHevyEvents(userId);
      result.recommendations = await generateRecommendations(userId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Hevy sync failed.";
      console.error("[sync] Hevy sync failed", { userId, message });
      result.hevyError = message;
    }
  }

  if ((!options.provider || options.provider === IntegrationProvider.WHOOP) && connected.has(IntegrationProvider.WHOOP)) {
    try {
      await syncWhoopAccountIdentity(userId).catch((error) => {
        console.error("[sync] WHOOP identity sync failed", {
          userId,
          message: error instanceof Error ? error.message : "WHOOP identity sync failed.",
        });
      });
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

  if ((!options.provider || options.provider === IntegrationProvider.OURA) && connected.has(IntegrationProvider.OURA)) {
    try {
      await syncOuraAccountIdentity(userId).catch((error) => {
        console.error("[sync] Oura identity sync failed", {
          userId,
          message: error instanceof Error ? error.message : "Oura identity sync failed.",
        });
      });
      result.ouraMetrics = await syncOuraRecentDailyMetrics(userId, options.whoopDays ?? 14);
      await prisma.syncState.upsert({
        where: { userId_provider: { userId, provider: IntegrationProvider.OURA } },
        update: { lastSyncedAt: new Date(), cursor: new Date().toISOString() },
        create: {
          userId,
          provider: IntegrationProvider.OURA,
          lastSyncedAt: new Date(),
          cursor: new Date().toISOString(),
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Oura sync failed.";
      console.error("[sync] Oura sync failed", { userId, message });
      result.ouraError = message;
    }
  }

  return result;
}

export async function syncAllActiveUsers(options: { force?: boolean; whoopDays?: number; provider?: IntegrationProvider } = {}) {
  const users = await prisma.user.findMany({
    where: {
      disabledAt: null,
      integrationTokens: options.provider
        ? { some: { provider: options.provider } }
        : { some: {} },
    },
    select: { id: true, email: true },
    orderBy: { createdAt: "asc" },
  });

  const results = [];
  for (const user of users) {
    try {
      results.push({
        userId: user.id,
        email: user.email,
        ...(await syncConnectedSources(user.id, options)),
      });
    } catch (error) {
      results.push({
        userId: user.id,
        email: user.email,
        error: error instanceof Error ? error.message : "Sync failed.",
      });
    }
  }

  return { users: results.length, results };
}
