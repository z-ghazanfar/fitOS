import { yyyyMmDd } from "@/lib/dates";

export type PrimaryWearableSource = "whoop" | "oura" | "none";

export type RecoveryMetricPoint = {
  source: Exclude<PrimaryWearableSource, "none">;
  date: Date;
  readinessScore: number | null;
  loadScore: number | null;
  sleepScore: number | null;
  sleepSeconds: number | null;
  hrvMs: number | null;
  restingHeartRate: number | null;
  weightKg: number | null;
  steps: number | null;
  activeCalories: number | null;
};

export function primaryWearableSource(modules: string[]): PrimaryWearableSource {
  const moduleSet = new Set(modules);
  if (moduleSet.has("oura")) return "oura";
  if (moduleSet.has("whoop")) return "whoop";
  return "none";
}

export function recoverySourceLabels(source: PrimaryWearableSource) {
  if (source === "oura") {
    return {
      name: "Oura",
      readinessLabel: "Oura Readiness",
      loadLabel: "Activity Score",
      loadHelper: "Oura 0-100 score",
      loadUnit: "%",
      sleepLabel: "Sleep Score",
      dynamicsEyebrow: "Oura Dynamics",
      dynamicsTitle: "Readiness and Activity",
      dynamicsChartTitle: "Oura readiness and activity",
      emptyReadinessCopy: "Connect Oura to unlock readiness interpretation.",
      noWearableCopy: "Connect Oura to blend readiness with your next training target.",
      sourceMissingWarning: "Oura is not connected.",
      insufficientDataWarning: "Less than 7 recent Oura days are available.",
    };
  }

  if (source === "none") {
    return {
      name: "Wearable",
      readinessLabel: "Readiness",
      loadLabel: "Activity",
      loadHelper: "Select a wearable",
      loadUnit: "",
      sleepLabel: "Sleep",
      dynamicsEyebrow: "Wearable Dynamics",
      dynamicsTitle: "Readiness and Activity",
      dynamicsChartTitle: "Wearable readiness and activity",
      emptyReadinessCopy: "Connect a wearable to unlock readiness interpretation.",
      noWearableCopy: "Connect a wearable to blend readiness with your next training target.",
      sourceMissingWarning: "A wearable is not connected.",
      insufficientDataWarning: "Less than 7 recent wearable days are available.",
    };
  }

  return {
    name: "WHOOP",
    readinessLabel: "WHOOP Recovery",
    loadLabel: "Daily Strain",
    loadHelper: "WHOOP 0-21 scale",
    loadUnit: "",
    sleepLabel: "Sleep",
    dynamicsEyebrow: "WHOOP Dynamics",
    dynamicsTitle: "Recovery and Strain",
    dynamicsChartTitle: "WHOOP recovery and strain",
    emptyReadinessCopy: "Connect WHOOP to unlock readiness interpretation.",
    noWearableCopy: "Connect WHOOP to blend readiness with your next training target.",
    sourceMissingWarning: "WHOOP is not connected.",
    insufficientDataWarning: "Less than 7 recent WHOOP days are available.",
  };
}

export function mapWhoopRecoveryMetric(day: {
  date: Date;
  recoveryScore: number | null;
  strain: number | null;
  sleepPerformance: number | null;
  sleepSeconds: number | null;
  hrvMs: number | null;
  restingHeartRate: number | null;
  weightKg: number | null;
}): RecoveryMetricPoint {
  return {
    source: "whoop",
    date: day.date,
    readinessScore: day.recoveryScore,
    loadScore: day.strain,
    sleepScore: day.sleepPerformance,
    sleepSeconds: day.sleepSeconds,
    hrvMs: day.hrvMs,
    restingHeartRate: day.restingHeartRate,
    weightKg: day.weightKg,
    steps: null,
    activeCalories: null,
  };
}

export function mapOuraRecoveryMetric(day: {
  date: Date;
  readinessScore: number | null;
  activityScore: number | null;
  sleepScore: number | null;
  sleepSeconds: number | null;
  hrvMs: number | null;
  restingHeartRate: number | null;
  steps: number | null;
  activeCalories: number | null;
}): RecoveryMetricPoint {
  return {
    source: "oura",
    date: day.date,
    readinessScore: day.readinessScore,
    loadScore: day.activityScore,
    sleepScore: day.sleepScore,
    sleepSeconds: day.sleepSeconds,
    hrvMs: day.hrvMs,
    restingHeartRate: day.restingHeartRate,
    weightKg: null,
    steps: day.steps,
    activeCalories: day.activeCalories,
  };
}

export function hasRecoverySignal(day: RecoveryMetricPoint) {
  return day.readinessScore != null || day.loadScore != null || day.sleepScore != null || day.hrvMs != null;
}

export function recoveryDateKey(day: RecoveryMetricPoint) {
  return yyyyMmDd(day.date);
}
