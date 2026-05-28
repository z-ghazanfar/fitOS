import { prisma } from "@/lib/prisma";
import { addUtcDays } from "@/lib/dates";

export const NUTRITION_TIME_ZONE = "America/New_York";

export type NutritionTotalsInput = {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
};

export function nutritionDateKey(input: Date, timeZone = NUTRITION_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(input);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  return `${byType.get("year")}-${byType.get("month")}-${byType.get("day")}`;
}

export function nutritionDateFromKey(dateKey: string) {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

export function parseNutritionDay(value?: string) {
  const trimmed = value?.trim();
  if (!trimmed || /^(today|now)$/i.test(trimmed)) {
    return nutritionDateFromKey(nutritionDateKey(new Date()));
  }
  if (/^yesterday$/i.test(trimmed)) {
    return addUtcDays(nutritionDateFromKey(nutritionDateKey(new Date())), -1);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return nutritionDateFromKey(trimmed);
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(+parsed)
    ? nutritionDateFromKey(nutritionDateKey(new Date()))
    : nutritionDateFromKey(nutritionDateKey(parsed));
}

export function emptyNutritionTotals(date: Date) {
  return {
    date,
    calories: 0,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
  };
}

export async function getDailyNutritionTotal(userId: string, inputDate: Date) {
  const date = nutritionDateFromKey(nutritionDateKey(inputDate, "UTC"));
  const daily = await prisma.dailyNutrition.findUnique({
    where: { userId_date: { userId, date } },
  });

  return daily ?? emptyNutritionTotals(date);
}

export async function setDailyNutritionTotal(userId: string, inputDate: Date, totals: NutritionTotalsInput) {
  const date = nutritionDateFromKey(nutritionDateKey(inputDate, "UTC"));
  const data = {
    calories: Math.round(totals.calories),
    proteinG: totals.proteinG,
    carbsG: totals.carbsG,
    fatG: totals.fatG,
  };

  return prisma.dailyNutrition.upsert({
    where: { userId_date: { userId, date } },
    update: data,
    create: {
      userId,
      date,
      ...data,
    },
  });
}
