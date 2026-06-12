"use server";

import { CoachPrimaryGoal, CoachProfileUpdatedBy } from "@prisma/client";
import { redirect } from "next/navigation";
import { updateCoachProfile } from "@/lib/ai/coach-profile";
import { clearSessionCookie, requireUser } from "@/lib/auth/session";
import { saveHevyApiKey, syncHevyBackfill, syncHevyEvents } from "@/lib/integrations/hevy";
import { generateRecommendations } from "@/lib/recommendations";
import { syncWhoopBodyMeasurement, syncWhoopRecentDailyMetrics } from "@/lib/integrations/whoop";
import { prisma } from "@/lib/prisma";
import { lbToKg, yyyyMmDd } from "@/lib/dates";
import { nutritionDateFromKey, nutritionDateKey, setDailyNutritionTotal } from "@/lib/nutrition";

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

export async function saveCoachProfileAction(formData: FormData) {
  const user = await requireUser();
  const rawGoal = String(formData.get("primaryGoal") ?? CoachPrimaryGoal.RECOMP_LEAN_MUSCLE);
  const primaryGoal = Object.values(CoachPrimaryGoal).includes(rawGoal as CoachPrimaryGoal)
    ? (rawGoal as CoachPrimaryGoal)
    : CoachPrimaryGoal.RECOMP_LEAN_MUSCLE;

  await updateCoachProfile(
    user.id,
    {
      primaryGoal,
      goalDescription: String(formData.get("goalDescription") ?? ""),
      currentPhase: String(formData.get("currentPhase") ?? ""),
      priority: String(formData.get("priority") ?? ""),
      coachNotes: String(formData.get("coachNotes") ?? ""),
    },
    {
      changeReason: String(formData.get("changeReason") ?? "Updated from FitOS Settings.").trim() || "Updated from FitOS Settings.",
      updatedBy: CoachProfileUpdatedBy.user,
    },
  );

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
  const file = formData.get("csvFile");
  const fileText = file instanceof File && file.size > 0 ? await file.text() : "";
  const unit = String(formData.get("unit") ?? "lb");
  const entries = parseWeightCsv(fileText || raw, unit === "kg" ? "kg" : "lb");

  let imported = 0;
  for (const entry of entries) {
    await prisma.bodyWeightLog.upsert({
      where: {
        userId_measuredAt_source: {
          userId: user.id,
          measuredAt: entry.measuredAt,
          source: entry.source,
        },
      },
      update: { weightKg: entry.weightKg },
      create: {
        userId: user.id,
        measuredAt: entry.measuredAt,
        weightKg: entry.weightKg,
        source: entry.source,
      },
    });
    imported += 1;
  }

  redirect(syncMessage({ notice: `Imported ${imported} historical weight entries.` }));
}

type WeightUnit = "lb" | "kg";

type ParsedWeightEntry = {
  measuredAt: Date;
  weightKg: number;
  source: string;
};

function parseWeightCsv(raw: string, fallbackUnit: WeightUnit) {
  const rows = raw
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter(Boolean);

  if (!rows.length) return [];

  const headers = splitCsvLine(rows[0]).map(normalizeHeader);
  const dateIndex = headers.findIndex((header) => header === "date" || header === "measuredat" || header === "datetime");
  const timeIndex = headers.findIndex((header) => header === "time");
  const weightIndex = headers.findIndex((header) => header === "weight" || header === "weightlb" || header === "weightkg");
  const hasHeader = dateIndex >= 0 && weightIndex >= 0;
  const hasBodyCompositionColumns = hasHeader && headers.some((header) => ["bmi", "bodyfat", "skeletalmuscle", "bmrkcal"].includes(header));
  const source = hasBodyCompositionColumns ? "apple_health_csv_import" : "manual_weight_import";
  const headerUnit = hasHeader && headers[weightIndex].includes("kg") ? "kg" : hasHeader && headers[weightIndex].includes("lb") ? "lb" : null;
  const unit = headerUnit ?? fallbackUnit;
  const entriesByDate = new Map<string, ParsedWeightEntry>();

  for (const row of rows.slice(hasHeader ? 1 : 0)) {
    const values = splitCsvLine(row);
    const dateRaw = values[hasHeader ? dateIndex : 0];
    const timeRaw = hasHeader && timeIndex >= 0 ? values[timeIndex] : undefined;
    const weightRaw = values[hasHeader ? weightIndex : 1];
    const measuredAt = parseWeightMeasuredAt(dateRaw, timeRaw);
    const parsedWeight = Number(weightRaw?.replace(/,/g, ""));

    if (!measuredAt || Number.isNaN(+measuredAt) || !Number.isFinite(parsedWeight) || parsedWeight <= 0) {
      continue;
    }

    const dateKey = measuredAt.toISOString().slice(0, 10);
    const current = entriesByDate.get(dateKey);
    const entry = {
      measuredAt,
      weightKg: unit === "kg" ? parsedWeight : lbToKg(parsedWeight),
      source,
    };

    if (!current || measuredAt.getTime() > current.measuredAt.getTime()) {
      entriesByDate.set(dateKey, entry);
    }
  }

  return [...entriesByDate.values()].sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime());
}

function parseWeightMeasuredAt(dateRaw?: string, timeRaw?: string) {
  if (!dateRaw) return null;
  const dateParts = parseDateParts(dateRaw);
  if (!dateParts) return null;
  const timeParts = parseTimeParts(timeRaw);
  return new Date(Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day, timeParts.hour, timeParts.minute, timeParts.second));
}

function parseDateParts(value: string) {
  const trimmed = value.trim();
  const iso = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) };
  }

  const slash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!slash) return null;

  const rawYear = Number(slash[3]);
  const year = rawYear < 100 ? (rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear) : rawYear;
  return { year, month: Number(slash[1]), day: Number(slash[2]) };
}

function parseTimeParts(value?: string) {
  const trimmed = (value ?? "").replace(/[\u00a0\u202f]/g, " ").trim();
  if (!trimmed) return { hour: 0, minute: 0, second: 0 };

  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?$/i);
  if (!match) return { hour: 0, minute: 0, second: 0 };

  const period = match[4]?.toLowerCase();
  let hour = Number(match[1]);
  if (period === "pm" && hour < 12) hour += 12;
  if (period === "am" && hour === 12) hour = 0;

  return { hour, minute: Number(match[2]), second: Number(match[3] ?? 0) };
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

function parseNutritionCsvDate(value?: string) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return nutritionDateFromKey(trimmed);
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(+parsed) ? null : nutritionDateFromKey(nutritionDateKey(parsed));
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
    redirect(syncMessage({ error: "No nutrition CSV rows found." }));
  }

  const headers = splitCsvLine(rows[0]).map(normalizeHeader);
  const headerIndex = (names: string[]) => headers.findIndex((header) => names.includes(header));
  const dateIndex = headerIndex(["date", "day", "loggedat", "time"]);
  const caloriesIndex = headerIndex(["calories", "calorie", "kcal", "energy"]);
  const proteinIndex = headerIndex(["protein", "proteing", "proteingrams"]);
  const carbsIndex = headerIndex(["carbs", "carbg", "carbohydrates", "carbohydrateg", "carbsgrams"]);
  const fatIndex = headerIndex(["fat", "fatg", "fatgrams"]);

  if (dateIndex === -1 || caloriesIndex === -1 || proteinIndex === -1) {
    redirect(syncMessage({ error: "Nutrition CSV needs at least date, calories, and protein columns." }));
  }

  const totalsByDate = new Map<string, { date: Date; calories: number; proteinG: number; carbsG: number; fatG: number }>();

  for (const row of rows.slice(1)) {
    const values = splitCsvLine(row);
    const date = parseNutritionCsvDate(values[dateIndex]);
    if (!date) continue;

    const calories = Math.round(numberFromCsv(values[caloriesIndex]));
    const proteinG = numberFromCsv(values[proteinIndex]);
    if (!calories && !proteinG) continue;

    const key = yyyyMmDd(date);
    const current = totalsByDate.get(key) ?? { date, calories: 0, proteinG: 0, carbsG: 0, fatG: 0 };
    current.calories += calories;
    current.proteinG += proteinG;
    current.carbsG += carbsIndex === -1 ? 0 : numberFromCsv(values[carbsIndex]);
    current.fatG += fatIndex === -1 ? 0 : numberFromCsv(values[fatIndex]);
    totalsByDate.set(key, current);
  }

  for (const total of totalsByDate.values()) {
    await setDailyNutritionTotal(user.id, total.date, total);
  }

  redirect(syncMessage({ notice: `Imported ${totalsByDate.size} nutrition days.` }));
}
