import { addUtcDays, startOfUtcDay, yyyyMmDd } from "@/lib/dates";
import type { DailyWeightPoint } from "@/lib/weight";

type NutritionLike = {
  date: Date;
  calories: number;
};

export type MaintenanceConfidence = "low" | "medium" | "high";

export type MaintenanceEstimate = {
  kcal: number | null;
  rawKcal: number | null;
  averageCalories: number | null;
  weightTrendLbPerWeek: number | null;
  estimatedDailySurplus: number | null;
  confidence: MaintenanceConfidence;
  calorieDays: number;
  weighInDays: number;
  lookbackDays: number;
  reason: string;
};

const lookbackDays = 28;
const smoothingDays = 7;
const ewmaAlpha = 0.15;
const maxDailyKcalMove = 50;

export function estimateAdaptiveMaintenance(nutrition: NutritionLike[], weights: DailyWeightPoint[], asOf = new Date()): MaintenanceEstimate {
  const anchors = buildAnchorDates(nutrition, weights, asOf);
  let adaptive: number | null = null;
  let latest: ReturnType<typeof rawMaintenanceForDate> | null = null;

  for (const anchor of anchors) {
    const raw = rawMaintenanceForDate(nutrition, weights, anchor);
    if (raw.rawKcal == null) continue;
    latest = raw;

    if (adaptive == null) {
      adaptive = raw.rawKcal;
      continue;
    }

    const next = adaptive + (raw.rawKcal - adaptive) * ewmaAlpha;
    const delta = Math.max(Math.min(next - adaptive, maxDailyKcalMove), -maxDailyKcalMove);
    adaptive += delta;
  }

  const finalRaw = rawMaintenanceForDate(nutrition, weights, asOf);
  const usable = latest ?? finalRaw;
  const confidence = confidenceFor(usable.calorieDays, usable.weighInDays);

  return {
    kcal: adaptive == null ? null : roundToNearest(adaptive, 25),
    rawKcal: usable.rawKcal,
    averageCalories: usable.averageCalories,
    weightTrendLbPerWeek: usable.weightTrendLbPerWeek,
    estimatedDailySurplus: usable.estimatedDailySurplus,
    confidence,
    calorieDays: usable.calorieDays,
    weighInDays: usable.weighInDays,
    lookbackDays,
    reason: reasonFor(confidence, usable.calorieDays, usable.weighInDays),
  };
}

function rawMaintenanceForDate(nutrition: NutritionLike[], weights: DailyWeightPoint[], asOf: Date) {
  const end = startOfUtcDay(asOf);
  const endExclusive = addUtcDays(end, 1);
  const start = addUtcDays(end, -(lookbackDays - 1));
  const calories = nutrition.filter((day) => day.calories > 0 && day.date >= start && day.date < endExclusive).map((day) => day.calories);
  const weightWindow = weights.filter((day) => day.measuredAt >= start && day.measuredAt < endExclusive);
  const averageCalories = average(calories);
  const smoothedWeights = smoothWeightPoints(weightWindow);
  const weightTrendLbPerWeek = regressionWeightTrend(smoothedWeights);
  const estimatedDailySurplus = weightTrendLbPerWeek == null ? null : Math.round((weightTrendLbPerWeek * 3500) / 7);
  const rawKcal = averageCalories == null || estimatedDailySurplus == null ? null : Math.round(averageCalories - estimatedDailySurplus);

  return {
    rawKcal,
    averageCalories,
    weightTrendLbPerWeek,
    estimatedDailySurplus,
    calorieDays: calories.length,
    weighInDays: weightWindow.length,
  };
}

function smoothWeightPoints(weights: DailyWeightPoint[]) {
  return weights.map((point, index) => {
    const trailing = weights.slice(Math.max(0, index - smoothingDays + 1), index + 1);
    return {
      measuredAt: point.measuredAt,
      weightLb: average(trailing.map((item) => item.weightLb)) ?? point.weightLb,
    };
  });
}

function regressionWeightTrend(points: Array<{ measuredAt: Date; weightLb: number }>) {
  if (points.length < 2) return null;
  const firstTime = points[0].measuredAt.getTime();
  const xs = points.map((point) => (point.measuredAt.getTime() - firstTime) / (24 * 60 * 60 * 1000));
  const ys = points.map((point) => point.weightLb);
  const xMean = average(xs);
  const yMean = average(ys);
  if (xMean == null || yMean == null) return null;

  let numerator = 0;
  let denominator = 0;
  for (let index = 0; index < points.length; index += 1) {
    numerator += (xs[index] - xMean) * (ys[index] - yMean);
    denominator += (xs[index] - xMean) ** 2;
  }
  if (denominator === 0) return null;
  return (numerator / denominator) * 7;
}

function buildAnchorDates(nutrition: NutritionLike[], weights: DailyWeightPoint[], asOf: Date) {
  const earliest = [...nutrition.map((day) => day.date), ...weights.map((day) => day.measuredAt)].sort((a, b) => a.getTime() - b.getTime())[0];
  if (!earliest) return [asOf];

  const anchors: Date[] = [];
  let cursor = startOfUtcDay(addUtcDays(earliest, lookbackDays - 1));
  const end = startOfUtcDay(asOf);
  while (cursor <= end) {
    anchors.push(cursor);
    cursor = addUtcDays(cursor, 1);
  }
  return anchors.length ? anchors : [asOf];
}

function confidenceFor(calorieDays: number, weighInDays: number): MaintenanceConfidence {
  if (calorieDays >= 21 && weighInDays >= 21) return "high";
  if (calorieDays >= 14 && weighInDays >= 10) return "medium";
  return "low";
}

function reasonFor(confidence: MaintenanceConfidence, calorieDays: number, weighInDays: number) {
  if (confidence === "high") return `High confidence from ${calorieDays} calorie days and ${weighInDays} weigh-ins.`;
  if (confidence === "medium") return `Medium confidence from ${calorieDays} calorie days and ${weighInDays} weigh-ins.`;
  return `Low confidence. Add more logged calorie days and weigh-ins to stabilize this estimate.`;
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function roundToNearest(value: number, nearest: number) {
  return Math.round(value / nearest) * nearest;
}
