 "use server";

import { redirect } from "next/navigation";
import { clearSessionCookie, requireUser } from "@/lib/auth/session";
import { saveHevyApiKey, syncHevyBackfill, syncHevyEvents } from "@/lib/integrations/hevy";
import { generateRecommendations } from "@/lib/recommendations";
import { syncWhoopBodyMeasurement, syncWhoopRecentDailyMetrics } from "@/lib/integrations/whoop";
import { prisma } from "@/lib/prisma";
import { lbToKg } from "@/lib/dates";

function syncMessage(params: Record<string, string | number>) {
  return `/?${new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)]),
  ).toString()}`;
}

export async function logout() {
  await clearSessionCookie();
  redirect("/login");
}

export async function saveHevyKeyAction(formData: FormData) {
  const user = await requireUser();
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  if (apiKey) {
    await saveHevyApiKey(user.id, apiKey);
  }
  redirect("/settings");
}

export async function runHevyBackfillAction() {
  const user = await requireUser();
  let target = "/";
  try {
    const result = await syncHevyBackfill(user.id);
    await generateRecommendations(user.id);
    target = syncMessage({ notice: `Backfilled ${result.imported} Hevy workouts.` });
  } catch (error) {
    target = syncMessage({ error: error instanceof Error ? error.message : "Hevy backfill failed." });
  }
  redirect(target);
}

export async function runHevyIncrementalAction() {
  const user = await requireUser();
  let target = "/";
  try {
    const result = await syncHevyEvents(user.id);
    await generateRecommendations(user.id);
    target = syncMessage({ notice: `Hevy sync complete: ${result.updated} updated, ${result.deleted} deleted.` });
  } catch (error) {
    target = syncMessage({ error: error instanceof Error ? error.message : "Hevy sync failed." });
  }
  redirect(target);
}

export async function runWhoopSyncAction() {
  const user = await requireUser();
  let target = "/";
  try {
    await syncWhoopBodyMeasurement(user.id);
    const metrics = await syncWhoopRecentDailyMetrics(user.id, 180);
    target = syncMessage({
      notice: `WHOOP backfill complete: ${metrics.recoveries} recoveries, ${metrics.cycles} strain cycles, ${metrics.sleeps} sleeps.`,
    });
  } catch (error) {
    target = syncMessage({ error: error instanceof Error ? error.message : "WHOOP sync failed." });
  }
  redirect(target);
}

export async function generateRecommendationsAction() {
  const user = await requireUser();
  await generateRecommendations(user.id);
  redirect("/");
}

export async function importWeightCsvAction(formData: FormData) {
  const user = await requireUser();
  const raw = String(formData.get("csv") ?? "");
  const unit = String(formData.get("unit") ?? "lb");
  const rows = raw
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter(Boolean);

  let imported = 0;
  for (const row of rows) {
    const [dateRaw, weightRaw] = row.split(",").map((value) => value?.trim());
    if (!dateRaw || !weightRaw || dateRaw.toLowerCase() === "date") {
      continue;
    }

    const measuredAt = new Date(`${dateRaw}T00:00:00.000Z`);
    const parsedWeight = Number(weightRaw);
    if (Number.isNaN(+measuredAt) || !Number.isFinite(parsedWeight) || parsedWeight <= 0) {
      continue;
    }

    const weightKg = unit === "kg" ? parsedWeight : lbToKg(parsedWeight);
    await prisma.bodyWeightLog.upsert({
      where: {
        userId_measuredAt_source: {
          userId: user.id,
          measuredAt,
          source: "manual_weight_import",
        },
      },
      update: { weightKg },
      create: {
        userId: user.id,
        measuredAt,
        weightKg,
        source: "manual_weight_import",
      },
    });
    imported += 1;
  }

  redirect(syncMessage({ notice: `Imported ${imported} historical weight entries.` }));
}
