 "use server";

import { redirect } from "next/navigation";
import { clearSessionCookie, requireUser } from "@/lib/auth/session";
import { saveHevyApiKey, syncHevyBackfill, syncHevyEvents } from "@/lib/integrations/hevy";
import { generateRecommendations } from "@/lib/recommendations";
import { syncWhoopBodyMeasurement, syncWhoopRecentDailyMetrics } from "@/lib/integrations/whoop";
import { prisma } from "@/lib/prisma";
import { lbToKg } from "@/lib/dates";
import { recomputeDailyNutrition } from "@/lib/nutrition";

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

function splitCsvLine(row: string) {
  const values: string[] = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < row.length; index += 1) {
    const char = row[index];
    const next = row[index + 1];
    if (char === "\"" && quoted && next === "\"") {
      current += "\"";
      index += 1;
    } else if (char === "\"") {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      values.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }

  values.push(current.trim());
  return values;
}

function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function numberFromCsv(value?: string) {
  if (!value) return 0;
  const parsed = Number(value.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function importNutritionCsvAction(formData: FormData) {
  const user = await requireUser();
  const file = formData.get("csvFile");
  const pasted = String(formData.get("csv") ?? "");
  const raw = file instanceof File && file.size > 0 ? await file.text() : pasted;
  const rows = raw
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter(Boolean);

  if (!rows.length) {
    redirect(`/nutrition?${new URLSearchParams({ error: "No nutrition CSV rows found." }).toString()}`);
  }

  const headers = splitCsvLine(rows[0]).map(normalizeHeader);
  const headerIndex = (names: string[]) => headers.findIndex((header) => names.includes(header));
  const dateIndex = headerIndex(["date", "day", "loggedat", "time"]);
  const mealIndex = headerIndex(["meal", "mealtext", "food", "description", "name"]);
  const caloriesIndex = headerIndex(["calories", "calorie", "kcal", "energy"]);
  const proteinIndex = headerIndex(["protein", "proteing", "proteingrams"]);
  const carbsIndex = headerIndex(["carbs", "carbg", "carbohydrates", "carbohydrateg", "carbsgrams"]);
  const fatIndex = headerIndex(["fat", "fatg", "fatgrams"]);

  if (dateIndex === -1 || caloriesIndex === -1 || proteinIndex === -1) {
    redirect(
      `/nutrition?${new URLSearchParams({ error: "Nutrition CSV needs at least date, calories, and protein columns." }).toString()}`,
    );
  }

  let imported = 0;
  const touchedDates: Date[] = [];

  for (const row of rows.slice(1)) {
    const values = splitCsvLine(row);
    const dateRaw = values[dateIndex];
    if (!dateRaw) continue;

    const loggedAt = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw)
      ? new Date(`${dateRaw}T12:00:00.000Z`)
      : new Date(dateRaw);
    if (Number.isNaN(+loggedAt)) continue;

    const calories = Math.round(numberFromCsv(values[caloriesIndex]));
    const proteinG = numberFromCsv(values[proteinIndex]);
    if (!calories && !proteinG) continue;

    await prisma.nutritionLog.create({
      data: {
        userId: user.id,
        loggedAt,
        mealText: values[mealIndex] || `Imported nutrition for ${dateRaw}`,
        calories,
        proteinG,
        carbsG: carbsIndex === -1 ? 0 : numberFromCsv(values[carbsIndex]),
        fatG: fatIndex === -1 ? 0 : numberFromCsv(values[fatIndex]),
        source: "nutrition_csv_import",
      },
    });
    touchedDates.push(loggedAt);
    imported += 1;
  }

  for (const date of touchedDates) {
    await recomputeDailyNutrition(user.id, date);
  }

  redirect(`/nutrition?${new URLSearchParams({ notice: `Imported ${imported} nutrition entries.` }).toString()}`);
}
