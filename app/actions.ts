"use server";

import { CoachPrimaryGoal, CoachProfileUpdatedBy } from "@prisma/client";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { updateCoachProfile } from "@/lib/ai/coach-profile";
import { clearSessionCookie, requireOwner, requireUser } from "@/lib/auth/session";
import { hashPassword } from "@/lib/auth/password";
import {
  createOAuthClient,
  oauthScopes,
  rotateOAuthClientSecret,
} from "@/lib/auth/oauth";
import { createShortcutToken } from "@/lib/auth/shortcut";
import { saveHevyApiKey, syncHevyBackfill, syncHevyEvents } from "@/lib/integrations/hevy";
import { generateRecommendations } from "@/lib/recommendations";
import { syncWhoopBodyMeasurement, syncWhoopRecentDailyMetrics } from "@/lib/integrations/whoop";
import { prisma } from "@/lib/prisma";
import { lbToKg, yyyyMmDd } from "@/lib/dates";
import { nutritionDateFromKey, nutritionDateKey, setDailyNutritionTotal } from "@/lib/nutrition";
import { estimateNutritionGoals, normalizeActivityLevel, numberFromForm } from "@/lib/nutrition-goals";
import {
  modulesFromOnboarding,
  normalizeTrainingSource,
  normalizeUseCases,
  normalizeWearableSource,
  saveSharedGptConfig,
} from "@/lib/onboarding";
import { syncOuraRecentDailyMetrics } from "@/lib/integrations/oura";

const sharedGptScopes = oauthScopes.filter((scope) => scope !== "weight:write");
const validOnboardingUseCases = new Set(["nutrition", "training", "recovery", "coach"]);

function syncMessage(params: Record<string, string | number>) {
  return `/?${new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)]),
  ).toString()}`;
}

async function setSettingsSecretFlash(value: Record<string, string>) {
  const cookieStore = await cookies();
  cookieStore.set("fitos_settings_secret_flash", JSON.stringify(value), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/settings",
    maxAge: 120,
  });
}

function randomTemporaryPassword() {
  return `FitOS-${crypto.randomBytes(9).toString("base64url")}`;
}

function safeSettingsReturn(value: FormDataEntryValue | null) {
  const raw = typeof value === "string" ? value : "";
  return raw === "/onboarding" || raw === "/" ? raw : "/settings";
}

function chatGptRedirectUris(gptId: string) {
  const trimmed = gptId.trim();
  const gptIdFromInput = trimmed.match(/g-[A-Za-z0-9_-]+/)?.[0] ?? trimmed;
  const canonicalId = gptIdFromInput.match(/^(g-[0-9a-f]+)(?:-.+)?$/i)?.[1];
  const ids = Array.from(new Set([gptIdFromInput, canonicalId].filter(Boolean)));

  return ids.flatMap((id) => [
    `https://chat.openai.com/aip/${id}/oauth/callback`,
    `https://chatgpt.com/aip/${id}/oauth/callback`,
  ]);
}

export async function logout() {
  await clearSessionCookie();
  redirect("/login");
}

export async function createUserAction(formData: FormData) {
  await requireOwner();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const displayName = String(formData.get("displayName") ?? "").trim();
  const role = String(formData.get("role") ?? "member") === "owner" ? "owner" : "member";
  const timezone = String(formData.get("timezone") ?? "America/New_York").trim() || "America/New_York";
  const unitSystem = String(formData.get("unitSystem") ?? "imperial") === "metric" ? "metric" : "imperial";
  const password = randomTemporaryPassword();

  if (!email) {
    redirect("/settings?error=Email%20is%20required.");
  }

  const user = await prisma.user.create({
    data: {
      email,
      displayName: displayName || null,
      role,
      timezone,
      unitSystem,
      passwordHash: await hashPassword(password),
    },
  });

  await setSettingsSecretFlash({
    type: "user-password",
    email: user.email,
    secret: password,
  });
  redirect("/settings?notice=User%20created.");
}

export async function disableUserAction(formData: FormData) {
  const owner = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  if (userId && userId !== owner.id) {
    await prisma.user.update({ where: { id: userId }, data: { disabledAt: new Date() } });
  }
  redirect("/settings?notice=User%20disabled.");
}

export async function scheduleUserDeletionAction(formData: FormData) {
  const owner = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  if (!userId || userId === owner.id) {
    redirect("/settings?error=You%20cannot%20delete%20that%20user.");
  }

  const now = new Date();
  await prisma.user.update({
    where: { id: userId },
    data: {
      disabledAt: now,
      deletionRequestedAt: now,
      deletionScheduledFor: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
    },
  });

  redirect("/settings?notice=User%20scheduled%20for%20deletion.%20Data%20is%20retained%20for%2030%20days.");
}

export async function restoreUserAction(formData: FormData) {
  const owner = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  if (userId && userId !== owner.id) {
    await prisma.user.update({
      where: { id: userId },
      data: {
        disabledAt: null,
        deletionRequestedAt: null,
        deletionScheduledFor: null,
      },
    });
  }
  redirect("/settings?notice=User%20restored.");
}

export async function approveWaitlistEntryAction(formData: FormData) {
  await requireOwner();
  const entryId = String(formData.get("entryId") ?? "");
  if (!entryId) {
    redirect("/settings?error=Waitlist%20request%20not%20found.");
  }

  const entry = await prisma.waitlistEntry.findUnique({ where: { id: entryId } });
  if (!entry) {
    redirect("/settings?error=Waitlist%20request%20not%20found.");
  }

  const existing = await prisma.user.findUnique({ where: { email: entry.email } });
  if (existing && !existing.disabledAt && !existing.deletionScheduledFor) {
    await prisma.waitlistEntry.update({
      where: { id: entry.id },
      data: { status: "approved" },
    });
    redirect("/settings?notice=Waitlist%20request%20approved.%20User%20already%20exists.");
  }

  const password = randomTemporaryPassword();
  const user = existing
    ? await prisma.user.update({
      where: { id: existing.id },
      data: {
        displayName: existing.displayName || entry.displayName,
        passwordHash: await hashPassword(password),
        disabledAt: null,
        deletionRequestedAt: null,
        deletionScheduledFor: null,
      },
    })
    : await prisma.user.create({
      data: {
        email: entry.email,
        displayName: entry.displayName,
        role: "member",
        passwordHash: await hashPassword(password),
      },
    });

  await prisma.waitlistEntry.update({
    where: { id: entry.id },
    data: { status: "approved" },
  });

  await setSettingsSecretFlash({
    type: "user-password",
    email: user.email,
    secret: password,
  });

  redirect("/settings?notice=Waitlist%20request%20approved.");
}

export async function rejectWaitlistEntryAction(formData: FormData) {
  await requireOwner();
  const entryId = String(formData.get("entryId") ?? "");
  if (!entryId) {
    redirect("/settings?error=Waitlist%20request%20not%20found.");
  }

  await prisma.waitlistEntry.update({
    where: { id: entryId },
    data: { status: "rejected" },
  });

  redirect("/settings?notice=Waitlist%20request%20rejected.");
}

export async function createOAuthClientAction(formData: FormData) {
  await requireOwner();
  const name = String(formData.get("name") ?? "FitOS Shared GPT").trim() || "FitOS Shared GPT";
  const gptId = String(formData.get("gptId") ?? "").trim();
  const customRedirects = String(formData.get("redirectUris") ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const redirectUris = gptId ? chatGptRedirectUris(gptId) : customRedirects;

  if (!redirectUris.length || !redirectUris.every((uri) => uri.startsWith("https://"))) {
    redirect("/settings?error=OAuth%20client%20needs%20HTTPS%20redirect%20URIs.");
  }

  const { client, clientSecret } = await createOAuthClient({
    name,
    redirectUris,
    scopes: sharedGptScopes,
  });

  await setSettingsSecretFlash({
    type: "oauth-client-secret",
    clientId: client.clientId,
    secret: clientSecret,
  });
  redirect("/settings?notice=OAuth%20client%20created.");
}

export async function rotateOAuthClientSecretAction(formData: FormData) {
  await requireOwner();
  const clientId = String(formData.get("clientId") ?? "");
  const { client, clientSecret } = await rotateOAuthClientSecret(clientId);
  await setSettingsSecretFlash({
    type: "oauth-client-secret",
    clientId: client.clientId,
    secret: clientSecret,
  });
  redirect("/settings?notice=OAuth%20client%20secret%20rotated.");
}

export async function revokeOAuthClientAction(formData: FormData) {
  await requireOwner();
  const clientId = String(formData.get("clientId") ?? "");
  if (clientId) {
    await prisma.oAuthClient.update({ where: { clientId }, data: { revokedAt: new Date() } });
  }
  redirect("/settings?notice=OAuth%20client%20revoked.");
}

export async function createShortcutTokenAction(formData: FormData) {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "Apple Health Shortcut").trim() || "Apple Health Shortcut";
  const { shortcutToken, token } = await createShortcutToken({ userId: user.id, name, scopes: ["weight:write"] });
  await setSettingsSecretFlash({
    type: "shortcut-token",
    tokenPrefix: shortcutToken.tokenPrefix,
    secret: token,
  });
  redirect("/settings?notice=Shortcut%20token%20created.");
}

export async function revokeShortcutTokenAction(formData: FormData) {
  const user = await requireUser();
  const tokenId = String(formData.get("tokenId") ?? "");
  if (tokenId) {
    await prisma.shortcutToken.updateMany({
      where: { id: tokenId, userId: user.id },
      data: { revokedAt: new Date() },
    });
  }
  redirect("/settings?notice=Shortcut%20token%20revoked.");
}

export async function saveHevyKeyAction(formData: FormData) {
  const user = await requireUser();
  const apiKey = String(formData.get("apiKey") ?? "").trim();
  if (apiKey) {
    await saveHevyApiKey(user.id, apiKey);
  }
  redirect("/settings");
}

export async function saveOnboardingPreferencesAction(formData: FormData) {
  const user = await requireUser();
  const useCases = normalizeUseCases(
    formData
      .getAll("modules")
      .map((value) => String(value))
      .filter((value) => validOnboardingUseCases.has(value)),
  );
  const trainingSource = normalizeTrainingSource(formData.get("trainingSource"));
  const wearableSource = normalizeWearableSource(formData.get("wearableSource"));
  const preservedModules = user.enabledModules.filter((module) => module === "apple_health" || module === "apple_watch");
  const enabledModules = Array.from(new Set([
    ...modulesFromOnboarding({
      useCases,
      wearableSource,
      trainingSource,
      completed: true,
    }),
    ...preservedModules,
  ])).sort();
  const unitSystem = String(formData.get("unitSystem") ?? user.unitSystem) === "metric" ? "metric" : "imperial";
  const timezone = String(formData.get("timezone") ?? user.timezone ?? "America/New_York").trim() || "America/New_York";
  const returnTo = safeSettingsReturn(formData.get("returnTo"));

  await prisma.user.update({
    where: { id: user.id },
    data: {
      enabledModules,
      timezone,
      unitSystem,
    },
  });

  redirect(`${returnTo}?notice=Setup%20preferences%20saved.`);
}

export async function saveNutritionGoalsAction(formData: FormData) {
  const user = await requireUser();
  const returnTo = safeSettingsReturn(formData.get("returnTo"));
  const unitSystem = String(formData.get("unitSystem") ?? user.unitSystem) === "metric" ? "metric" : "imperial";
  const height = numberFromForm(formData, "height");
  const weight = numberFromForm(formData, "weight");
  const age = numberFromForm(formData, "age");
  const activityLevel = normalizeActivityLevel(formData.get("activityLevel"));
  const bodyWeightLb = weight == null ? user.bodyWeightLb : unitSystem === "metric" ? weight * 2.2046226218 : weight;
  const heightCm = height == null ? user.heightCm : unitSystem === "metric" ? height : height * 2.54;
  const estimated = estimateNutritionGoals({ weightLb: bodyWeightLb, age, activityLevel });
  const calorieGoal = numberFromForm(formData, "calorieGoal") ?? estimated.calorieGoal;
  const proteinGoalG = numberFromForm(formData, "proteinGoalG") ?? estimated.proteinGoalG;
  const carbsGoalG = numberFromForm(formData, "carbsGoalG") ?? estimated.carbsGoalG;
  const fatGoalG = numberFromForm(formData, "fatGoalG") ?? estimated.fatGoalG;

  await prisma.user.update({
    where: { id: user.id },
    data: {
      unitSystem,
      heightCm,
      age: age == null ? null : Math.min(Math.max(Math.round(age), 13), 100),
      activityLevel,
      bodyWeightLb,
      calorieGoal: Math.min(Math.max(Math.round(calorieGoal), 800), 8000),
      proteinGoalG: Math.min(Math.max(Math.round(proteinGoalG), 20), 500),
      proteinGoalPerLb: bodyWeightLb && bodyWeightLb > 0 ? Math.min(Math.max(proteinGoalG / bodyWeightLb, 0.25), 2.5) : user.proteinGoalPerLb,
      carbsGoalG: Math.min(Math.max(Math.round(carbsGoalG), 0), 1200),
      fatGoalG: Math.min(Math.max(Math.round(fatGoalG), 10), 400),
    },
  });

  redirect(`${returnTo}?notice=Nutrition%20targets%20saved.`);
}

export async function saveSharedGptConfigAction(formData: FormData) {
  await requireOwner();
  const sharedGptUrl = String(formData.get("sharedGptUrl") ?? "").trim();
  const sharedGptClientId = String(formData.get("sharedGptClientId") ?? "").trim();

  if (sharedGptUrl && !sharedGptUrl.startsWith("https://chatgpt.com/g/") && !sharedGptUrl.startsWith("https://chat.openai.com/g/")) {
    redirect("/settings?error=Shared%20GPT%20URL%20must%20be%20a%20ChatGPT%20GPT%20URL.");
  }

  await saveSharedGptConfig({ sharedGptUrl, sharedGptClientId });
  redirect("/settings?notice=Shared%20GPT%20setup%20saved.");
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
    const measurementCopy = result.bodyMeasurements ? ` Imported ${result.bodyMeasurements} body measurements.` : "";
    target = syncMessage({ notice: `Backfilled ${result.imported} Hevy workouts.${measurementCopy}` });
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
    const measurementCopy = result.bodyMeasurements ? ` Imported ${result.bodyMeasurements} body measurements.` : "";
    target = syncMessage({ notice: `Hevy sync complete: ${result.updated} updated, ${result.deleted} deleted.${measurementCopy}` });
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

export async function runOuraSyncAction() {
  const user = await requireUser();
  let target = "/";
  try {
    const metrics = await syncOuraRecentDailyMetrics(user.id, 180);
    target = syncMessage({
      notice: `Oura backfill complete: ${metrics.days} days, ${metrics.readiness} readiness records, ${metrics.dailySleeps} sleep scores.`,
    });
  } catch (error) {
    target = syncMessage({ error: error instanceof Error ? error.message : "Oura sync failed." });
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
  const source = hasBodyCompositionColumns ? "body_composition_csv_import" : "manual_weight_import";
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
