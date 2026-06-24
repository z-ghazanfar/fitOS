import { IntegrationProvider } from "@prisma/client";
import { getOrCreateCoachProfile } from "@/lib/ai/coach-profile";
import { addUtcDays, kgToLb, localDateKey, startOfUtcDay, yyyyMmDd } from "@/lib/dates";
import { nutritionGoalsFromUser } from "@/lib/nutrition-goals";
import { prisma } from "@/lib/prisma";
import {
  mapOuraRecoveryMetric,
  mapWhoopRecoveryMetric,
  primaryWearableSource,
  type RecoveryMetricPoint,
  recoverySourceLabels,
} from "@/lib/recovery";

const allowedWindows = [7, 14, 30, 60, 90] as const;

type MetricPoint = {
  source: "whoop" | "oura";
  date: string;
  recoveryScore: number | null;
  readinessScore: number | null;
  loadScore: number | null;
  hrvMs: number | null;
  restingHeartRate: number | null;
  strain: number | null;
  sleepPerformance: number | null;
  sleepScore: number | null;
  sleepHours: number | null;
  steps: number | null;
  activeCalories: number | null;
};

type Numeric = number | null | undefined;
type ProgressSession = {
  date: string;
  workoutTitle: string | null;
  exerciseIndex: number | null;
  exercisePosition: number | null;
  setCount: number;
  volumeLb: number | null;
  averageReps: number | null;
  estimatedOneRmLb: number | null;
  maxWeightLb: number | null;
  repsAtMaxWeight: number | null;
};

export function normalizeWindow(value: string | null, allowed: number[] = [...allowedWindows], fallback = 30) {
  const parsed = Number(value);
  return allowed.includes(parsed) ? parsed : fallback;
}

export function normalizeDays(value: string | null, fallback = 90, max = 180) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(Math.round(parsed), max));
}

function iso(input: Date | null | undefined) {
  return input ? input.toISOString() : null;
}

function round(value: Numeric, digits = 1) {
  if (value == null || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function average(values: Numeric[]) {
  const filtered = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (!filtered.length) return null;
  return filtered.reduce((sum, value) => sum + value, 0) / filtered.length;
}

function sum(values: Numeric[]) {
  return values.reduce<number>((total, value) => total + (value ?? 0), 0);
}

function delta(current: Numeric, previous: Numeric, digits = 1) {
  if (current == null || previous == null) return null;
  return round(current - previous, digits);
}

function percentDelta(current: Numeric, previous: Numeric) {
  if (current == null || previous == null || previous === 0) return null;
  return round(((current - previous) / previous) * 100, 1);
}

function splitWindow<T>(items: T[]) {
  const midpoint = Math.floor(items.length / 2);
  return {
    previous: items.slice(0, midpoint),
    recent: items.slice(midpoint),
  };
}

function metricPoint(day: RecoveryMetricPoint): MetricPoint {
  return {
    source: day.source,
    date: yyyyMmDd(day.date),
    recoveryScore: round(day.readinessScore, 0),
    readinessScore: round(day.readinessScore, 0),
    loadScore: round(day.loadScore, 1),
    hrvMs: round(day.hrvMs, 0),
    restingHeartRate: day.restingHeartRate,
    strain: day.source === "whoop" ? round(day.loadScore, 1) : null,
    sleepPerformance: round(day.sleepScore, 0),
    sleepScore: round(day.sleepScore, 0),
    sleepHours: day.sleepSeconds == null ? null : round(day.sleepSeconds / 3600, 1),
    steps: day.steps,
    activeCalories: day.activeCalories,
  };
}

function trendSummary<T>(items: T[], picker: (item: T) => Numeric, digits = 1) {
  const { previous, recent } = splitWindow(items);
  const recentAverage = average(recent.map(picker));
  const previousAverage = average(previous.map(picker));
  return {
    recentAverage: round(recentAverage, digits),
    previousAverage: round(previousAverage, digits),
    delta: delta(recentAverage, previousAverage, digits),
    percentDelta: percentDelta(recentAverage, previousAverage),
  };
}

function bestSetSummary(sets: Array<{ weightKg: number | null; reps: number | null; estimatedOneRmKg: number | null }>) {
  const bestByE1rm = [...sets].sort((a, b) => (b.estimatedOneRmKg ?? 0) - (a.estimatedOneRmKg ?? 0))[0];
  const bestByLoad = [...sets].sort((a, b) => (b.weightKg ?? 0) - (a.weightKg ?? 0))[0];
  return {
    estimatedOneRmLb: bestByE1rm?.estimatedOneRmKg == null ? null : round(kgToLb(bestByE1rm.estimatedOneRmKg), 0),
    maxWeightLb: bestByLoad?.weightKg == null ? null : round(kgToLb(bestByLoad.weightKg), 0),
    repsAtMaxWeight: bestByLoad?.reps ?? null,
  };
}

async function freshness(userId: string) {
  const states = await prisma.syncState.findMany({ where: { userId } });
  return {
    generatedAt: new Date().toISOString(),
    syncStates: states.map((state) => ({
      provider: state.provider,
      lastSyncedAt: iso(state.lastSyncedAt),
      cursor: state.cursor,
      isStale: !state.lastSyncedAt || Date.now() - state.lastSyncedAt.getTime() > 24 * 60 * 60 * 1000,
    })),
  };
}

function summarizeProgressSessions(sessions: ProgressSession[]) {
  const first = sessions[0] ?? null;
  const latest = sessions.at(-1) ?? null;
  const recent = sessions.slice(-5);
  const estimatedOneRms = sessions
    .map((session) => session.estimatedOneRmLb)
    .filter((value): value is number => value != null);
  const volumes = sessions.map((session) => session.volumeLb).filter((value): value is number => value != null);

  return {
    exposureCount: sessions.length,
    firstSession: first,
    latestSession: latest,
    changes: {
      estimatedOneRmDeltaLb: delta(latest?.estimatedOneRmLb, first?.estimatedOneRmLb, 0),
      estimatedOneRmPercentDelta: percentDelta(latest?.estimatedOneRmLb, first?.estimatedOneRmLb),
      volumeDeltaLb: delta(latest?.volumeLb, first?.volumeLb, 0),
      volumePercentDelta: percentDelta(latest?.volumeLb, first?.volumeLb),
    },
    peakEstimatedOneRmLb: estimatedOneRms.length ? Math.max(...estimatedOneRms) : null,
    averageEstimatedOneRmLb: round(average(estimatedOneRms), 0),
    averageVolumeLb: round(average(volumes), 0),
    recentAverageEstimatedOneRmLb: round(average(recent.map((session) => session.estimatedOneRmLb)), 0),
    recentAverageVolumeLb: round(average(recent.map((session) => session.volumeLb)), 0),
    recentSessions: recent,
  };
}

async function connectedProviders(userId: string) {
  const integrations = await prisma.integrationToken.findMany({
    where: { userId },
    select: { provider: true },
  });
  return integrations.map((integration) => integration.provider);
}

export async function getAiSnapshot(userId: string) {
  const now = new Date();
  const start30 = addUtcDays(now, -30);
  const start14 = addUtcDays(now, -14);
  const [user, providers, dataFreshness, latestWhoop, recentWhoop, latestOura, recentOura, recentNutrition, recentWeights, workouts, sets] =
    await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { calorieGoal: true, proteinGoalPerLb: true, proteinGoalG: true, carbsGoalG: true, fatGoalG: true, bodyWeightLb: true, heightCm: true, age: true, activityLevel: true, enabledModules: true },
      }),
      connectedProviders(userId),
      freshness(userId),
      prisma.whoopDailyMetric.findFirst({ where: { userId }, orderBy: { date: "desc" } }),
      prisma.whoopDailyMetric.findMany({ where: { userId, date: { gte: start14 } }, orderBy: { date: "asc" } }),
      prisma.ouraDailyMetric.findFirst({ where: { userId }, orderBy: { date: "desc" } }),
      prisma.ouraDailyMetric.findMany({ where: { userId, date: { gte: start14 } }, orderBy: { date: "asc" } }),
      prisma.dailyNutrition.findMany({ where: { userId, date: { gte: start14 } }, orderBy: { date: "asc" } }),
      prisma.bodyWeightLog.findMany({
        where: { userId, measuredAt: { gte: start30 }, source: { not: "whoop_body_measurement" } },
        orderBy: { measuredAt: "asc" },
      }),
      prisma.hevyWorkout.findMany({ where: { userId, startTime: { gte: start30 } }, orderBy: { startTime: "desc" } }),
      prisma.hevyExerciseSet.findMany({ where: { userId, performedAt: { gte: start30 } }, orderBy: { performedAt: "asc" } }),
    ]);
  const wearableSource = primaryWearableSource(user.enabledModules);
  const recoveryLabels = recoverySourceLabels(wearableSource);
  const recentRecovery =
    wearableSource === "oura"
      ? recentOura.map(mapOuraRecoveryMetric)
      : wearableSource === "whoop"
        ? recentWhoop.map(mapWhoopRecoveryMetric)
        : [];
  const latestRecovery =
    wearableSource === "oura" && latestOura
      ? mapOuraRecoveryMetric(latestOura)
      : wearableSource === "whoop" && latestWhoop
        ? mapWhoopRecoveryMetric(latestWhoop)
        : null;

  const totalVolumeLb = sum(sets.map((set) => (set.volumeKg == null ? null : kgToLb(set.volumeKg))));
  const latestWeight = recentWeights.at(-1);
  const firstWeight = recentWeights[0];
  const latestNutrition = recentNutrition.at(-1);
  const latestWorkout = workouts[0];

  return {
    dataFreshness,
    connectedProviders: providers,
    profile: {
      heightCm: user.heightCm,
      age: user.age,
      activityLevel: user.activityLevel,
      bodyWeightLb: user.bodyWeightLb,
      calorieGoal: user.calorieGoal,
      proteinGoalPerLb: user.proteinGoalPerLb,
      goals: nutritionGoalsFromUser(user),
    },
    latest: {
      wearable: latestRecovery ? metricPoint(latestRecovery) : null,
      whoop: latestRecovery ? metricPoint(latestRecovery) : null,
      nutrition: latestNutrition
        ? {
            date: yyyyMmDd(latestNutrition.date),
            calories: latestNutrition.calories,
            proteinG: round(latestNutrition.proteinG, 0),
            carbsG: round(latestNutrition.carbsG, 0),
            fatG: round(latestNutrition.fatG, 0),
          }
        : null,
      bodyWeightLb: latestWeight ? round(kgToLb(latestWeight.weightKg), 1) : null,
      latestWorkout: latestWorkout
        ? { title: latestWorkout.title, startTime: iso(latestWorkout.startTime), durationMinutes: latestWorkout.endTime ? round((+latestWorkout.endTime - +latestWorkout.startTime) / 60000, 0) : null }
        : null,
    },
    recentSignals: {
      last14Days: {
        recovery: trendSummary(recentRecovery, (day) => day.readinessScore, 0),
        readiness: trendSummary(recentRecovery, (day) => day.readinessScore, 0),
        hrvMs: trendSummary(recentRecovery, (day) => day.hrvMs, 0),
        restingHeartRate: trendSummary(recentRecovery, (day) => day.restingHeartRate, 0),
        strain: wearableSource === "whoop" ? trendSummary(recentRecovery, (day) => day.loadScore, 1) : null,
        activityScore: wearableSource === "oura" ? trendSummary(recentRecovery, (day) => day.loadScore, 1) : null,
        sleepPerformance: trendSummary(recentRecovery, (day) => day.sleepScore, 0),
        sleepScore: trendSummary(recentRecovery, (day) => day.sleepScore, 0),
        calories: trendSummary(recentNutrition, (day) => day.calories, 0),
        proteinG: trendSummary(recentNutrition, (day) => day.proteinG, 0),
      },
      last30Days: {
        workoutCount: workouts.length,
        trainingDays: new Set(workouts.map((workout) => localDateKey(workout.startTime))).size,
        totalVolumeLb: round(totalVolumeLb, 0),
        averageDailyVolumeLb: round(totalVolumeLb / 30, 0),
        bodyWeightDeltaLb: latestWeight && firstWeight ? round(kgToLb(latestWeight.weightKg - firstWeight.weightKg), 1) : null,
      },
    },
    dataWarnings: [
      wearableSource === "whoop" && !providers.includes(IntegrationProvider.WHOOP) ? recoveryLabels.sourceMissingWarning : null,
      wearableSource === "oura" && !providers.includes(IntegrationProvider.OURA) ? recoveryLabels.sourceMissingWarning : null,
      !providers.includes(IntegrationProvider.HEVY) ? "Hevy is not connected." : null,
      wearableSource !== "none" && recentRecovery.length < 7 ? recoveryLabels.insufficientDataWarning : null,
      workouts.length < 4 ? "Less than 4 workouts are available in the last 30 days." : null,
    ].filter(Boolean),
  };
}

export async function getAiProgression(userId: string, windowDays: number) {
  const start = addUtcDays(new Date(), -windowDays);
  const sets = await prisma.hevyExerciseSet.findMany({
    where: {
      userId,
      performedAt: { gte: start },
      setType: { in: ["normal", "failure"] },
      weightKg: { not: null },
      reps: { not: null },
    },
    orderBy: { performedAt: "asc" },
  });

  const byExercise = new Map<string, typeof sets>();
  for (const set of sets) {
    const key = set.exerciseTemplateId ?? set.exerciseTitle;
    byExercise.set(key, [...(byExercise.get(key) ?? []), set]);
  }

  const exercises = Array.from(byExercise.entries())
    .map(([key, exerciseSets]) => {
      const exposures = new Map<string, typeof exerciseSets>();
      for (const set of exerciseSets) {
        const dayKey = localDateKey(set.performedAt);
        exposures.set(dayKey, [...(exposures.get(dayKey) ?? []), set]);
      }
      const sessions = Array.from(exposures.entries()).map(([date, sessionSets]) => {
        const volumeLb = sum(sessionSets.map((set) => (set.volumeKg == null ? null : kgToLb(set.volumeKg))));
        const exerciseIndex = sessionSets[0]?.exerciseIndex ?? null;
        return {
          date,
          workoutTitle: sessionSets[0]?.workoutTitle ?? null,
          exerciseIndex,
          exercisePosition: exerciseIndex == null ? null : exerciseIndex + 1,
          setCount: sessionSets.length,
          volumeLb: round(volumeLb, 0),
          averageReps: round(average(sessionSets.map((set) => set.reps)), 1),
          ...bestSetSummary(sessionSets),
        };
      });

      const byWorkoutTitle = new Map<string, ProgressSession[]>();
      for (const session of sessions) {
        const workoutTitle = session.workoutTitle ?? "Untitled workout";
        byWorkoutTitle.set(workoutTitle, [...(byWorkoutTitle.get(workoutTitle) ?? []), session]);
      }
      const contextsByWorkout = Array.from(byWorkoutTitle.entries())
        .map(([workoutTitle, contextSessions]) => {
          const positions = contextSessions
            .map((session) => session.exercisePosition)
            .filter((value): value is number => value != null);
          return {
            workoutTitle,
            typicalExercisePosition: round(average(positions), 1),
            exercisePositionRange: positions.length
              ? { min: Math.min(...positions), max: Math.max(...positions) }
              : { min: null, max: null },
            ...summarizeProgressSessions(contextSessions),
          };
        })
        .sort((a, b) => b.exposureCount - a.exposureCount);

      return {
        exerciseKey: key,
        exerciseTitle: exerciseSets[0]?.exerciseTitle ?? key,
        workoutTitles: Array.from(new Set(sessions.map((session) => session.workoutTitle).filter(Boolean))),
        frequencyPerWeek: round((sessions.length / windowDays) * 7, 2),
        overall: summarizeProgressSessions(sessions),
        contextsByWorkout,
      };
    })
    .sort((a, b) => {
      return b.overall.exposureCount - a.overall.exposureCount;
    });

  return {
    dataFreshness: await freshness(userId),
    windowDays,
    summary: {
      exerciseCount: exercises.length,
      totalExerciseExposures: exercises.reduce((total, exercise) => total + exercise.overall.exposureCount, 0),
      exercisesWithMultipleExposures: exercises.filter((exercise) => exercise.overall.exposureCount >= 2).length,
      exercisesWithSingleExposure: exercises.filter((exercise) => exercise.overall.exposureCount === 1).length,
    },
    exercises,
  };
}

export async function getAiRecoveryTraining(userId: string, windowDays: number) {
  const start = startOfUtcDay(addUtcDays(new Date(), -windowDays));
  const [user, whoop, oura, workouts, sets, nutrition, weights] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { enabledModules: true },
    }),
    prisma.whoopDailyMetric.findMany({ where: { userId, date: { gte: start } }, orderBy: { date: "asc" } }),
    prisma.ouraDailyMetric.findMany({ where: { userId, date: { gte: start } }, orderBy: { date: "asc" } }),
    prisma.hevyWorkout.findMany({ where: { userId, startTime: { gte: start } }, orderBy: { startTime: "asc" } }),
    prisma.hevyExerciseSet.findMany({ where: { userId, performedAt: { gte: start } }, orderBy: { performedAt: "asc" } }),
    prisma.dailyNutrition.findMany({ where: { userId, date: { gte: start } }, orderBy: { date: "asc" } }),
    prisma.bodyWeightLog.findMany({
      where: { userId, measuredAt: { gte: start }, source: { not: "whoop_body_measurement" } },
      orderBy: { measuredAt: "asc" },
    }),
  ]);
  const wearableSource = primaryWearableSource(user.enabledModules);
  const recovery =
    wearableSource === "oura"
      ? oura.map(mapOuraRecoveryMetric)
      : wearableSource === "whoop"
        ? whoop.map(mapWhoopRecoveryMetric)
        : [];

  const workoutsByDate = new Map<string, number>();
  for (const workout of workouts) {
    const key = localDateKey(workout.startTime);
    workoutsByDate.set(key, (workoutsByDate.get(key) ?? 0) + 1);
  }
  const volumeByDate = new Map<string, number>();
  for (const set of sets) {
    const key = localDateKey(set.performedAt);
    volumeByDate.set(key, (volumeByDate.get(key) ?? 0) + kgToLb(set.volumeKg ?? 0));
  }
  const nutritionByDate = new Map(nutrition.map((day) => [yyyyMmDd(day.date), day]));

  const days = recovery.map((day) => {
    const date = yyyyMmDd(day.date);
    const nutritionDay = nutritionByDate.get(date);
    return {
      ...metricPoint(day),
      workoutCount: workoutsByDate.get(date) ?? 0,
      trainingVolumeLb: round(volumeByDate.get(date) ?? 0, 0),
      calories: nutritionDay?.calories ?? null,
      proteinG: nutritionDay ? round(nutritionDay.proteinG, 0) : null,
    };
  });

  const highLoadThreshold = wearableSource === "oura" ? 75 : 14;
  const veryHighLoadThreshold = wearableSource === "oura" ? 80 : 16;
  const lowRecoveryHighLoadDays = days.filter((day) => (day.recoveryScore ?? 100) < 34 && (day.loadScore ?? 0) >= highLoadThreshold);
  const highLoadLowSleepDays = days.filter((day) => (day.loadScore ?? 0) >= veryHighLoadThreshold && (day.sleepPerformance ?? 100) < 70);
  const latestWeight = weights.at(-1);
  const firstWeight = weights[0];

  return {
    dataFreshness: await freshness(userId),
    windowDays,
    summary: {
      training: {
        workoutCount: workouts.length,
        trainingDays: new Set(workouts.map((workout) => localDateKey(workout.startTime))).size,
        totalVolumeLb: round(sum(sets.map((set) => (set.volumeKg == null ? null : kgToLb(set.volumeKg)))), 0),
      },
      wearable: {
        source: wearableSource,
        recovery: trendSummary(recovery, (day) => day.readinessScore, 0),
        readiness: trendSummary(recovery, (day) => day.readinessScore, 0),
        hrvMs: trendSummary(recovery, (day) => day.hrvMs, 0),
        restingHeartRate: trendSummary(recovery, (day) => day.restingHeartRate, 0),
        loadScore: trendSummary(recovery, (day) => day.loadScore, 1),
        strain: wearableSource === "whoop" ? trendSummary(recovery, (day) => day.loadScore, 1) : null,
        activityScore: wearableSource === "oura" ? trendSummary(recovery, (day) => day.loadScore, 1) : null,
        sleepPerformance: trendSummary(recovery, (day) => day.sleepScore, 0),
        sleepScore: trendSummary(recovery, (day) => day.sleepScore, 0),
      },
      whoop: {
        recovery: trendSummary(recovery, (day) => day.readinessScore, 0),
        hrvMs: trendSummary(recovery, (day) => day.hrvMs, 0),
        restingHeartRate: trendSummary(recovery, (day) => day.restingHeartRate, 0),
        strain: wearableSource === "whoop" ? trendSummary(recovery, (day) => day.loadScore, 1) : null,
        sleepPerformance: trendSummary(recovery, (day) => day.sleepScore, 0),
      },
      fueling: {
        calories: trendSummary(nutrition, (day) => day.calories, 0),
        proteinG: trendSummary(nutrition, (day) => day.proteinG, 0),
        bodyWeightDeltaLb: latestWeight && firstWeight ? round(kgToLb(latestWeight.weightKg - firstWeight.weightKg), 1) : null,
      },
      fatigueSignals: {
        lowRecoveryHighLoadDayCount: lowRecoveryHighLoadDays.length,
        highStrainLowSleepDayCount: highLoadLowSleepDays.length,
        highLoadLowSleepDayCount: highLoadLowSleepDays.length,
      },
    },
    days,
  };
}

export async function getAiWorkouts(userId: string, days: number) {
  const start = addUtcDays(new Date(), -days);
  const workouts = await prisma.hevyWorkout.findMany({
    where: { userId, startTime: { gte: start } },
    orderBy: { startTime: "desc" },
    take: 80,
    include: {
      sets: {
        orderBy: [{ exerciseIndex: "asc" }, { setIndex: "asc" }],
      },
    },
  });

  return {
    dataFreshness: await freshness(userId),
    days,
    workoutCount: workouts.length,
    workouts: workouts.map((workout) => {
      const exercises = new Map<string, typeof workout.sets>();
      for (const set of workout.sets) {
        const key = `${set.exerciseIndex}:${set.exerciseTemplateId ?? set.exerciseTitle}`;
        exercises.set(key, [...(exercises.get(key) ?? []), set]);
      }
      return {
        id: workout.externalId,
        title: workout.title,
        startTime: iso(workout.startTime),
        endTime: iso(workout.endTime),
        durationMinutes: workout.endTime ? round((+workout.endTime - +workout.startTime) / 60000, 0) : null,
        totalVolumeLb: round(sum(workout.sets.map((set) => (set.volumeKg == null ? null : kgToLb(set.volumeKg)))), 0),
        exercises: Array.from(exercises.values()).map((exerciseSets) => ({
          title: exerciseSets[0]?.exerciseTitle ?? "Untitled exercise",
          setCount: exerciseSets.length,
          volumeLb: round(sum(exerciseSets.map((set) => (set.volumeKg == null ? null : kgToLb(set.volumeKg)))), 0),
          ...bestSetSummary(exerciseSets),
          sets: exerciseSets.map((set) => ({
            setType: set.setType,
            weightLb: set.weightKg == null ? null : round(kgToLb(set.weightKg), 1),
            reps: set.reps,
            rpe: set.rpe,
            estimatedOneRmLb: set.estimatedOneRmKg == null ? null : round(kgToLb(set.estimatedOneRmKg), 0),
          })),
        })),
      };
    }),
  };
}

export async function getAiCoachReport(userId: string, windowDays: number) {
  const start = startOfUtcDay(addUtcDays(new Date(), -windowDays));
  const [profile, user, progression, recoveryTraining, weights] = await Promise.all([
    getOrCreateCoachProfile(userId),
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { calorieGoal: true, proteinGoalPerLb: true, proteinGoalG: true, carbsGoalG: true, fatGoalG: true, bodyWeightLb: true },
    }),
    getAiProgression(userId, windowDays),
    getAiRecoveryTraining(userId, windowDays),
    prisma.bodyWeightLog.findMany({
      where: { userId, measuredAt: { gte: start }, source: { not: "whoop_body_measurement" } },
      orderBy: { measuredAt: "asc" },
    }),
  ]);

  const goals = nutritionGoalsFromUser(user);
  const firstWeight = weights[0];
  const latestWeight = weights.at(-1);
  const bodyWeightDeltaLb =
    firstWeight && latestWeight ? round(kgToLb(latestWeight.weightKg - firstWeight.weightKg), 1) : recoveryTraining.summary.fueling.bodyWeightDeltaLb;
  const bodyWeightPercentDelta =
    bodyWeightDeltaLb == null || firstWeight == null || firstWeight.weightKg === 0
      ? null
      : round((bodyWeightDeltaLb / kgToLb(firstWeight.weightKg)) * 100, 1);
  return {
    dataFreshness: await freshness(userId),
    windowDays,
    coachProfile: {
      primaryGoal: profile.primaryGoal,
      goalDescription: profile.goalDescription,
      currentPhase: profile.currentPhase,
      priority: profile.priority,
      coachNotes: profile.coachNotes,
      updatedBy: profile.updatedBy,
      updatedAt: profile.updatedAt.toISOString(),
    },
    performance: {
      summary: progression.summary,
      exercises: progression.exercises.slice(0, 15),
    },
    nutritionAndBodyweight: {
      calorieGoal: goals.calorieGoal,
      proteinGoal: goals.proteinGoalG || null,
      carbsGoal: goals.carbsGoalG,
      fatGoal: goals.fatGoalG,
      calories: recoveryTraining.summary.fueling.calories,
      proteinG: recoveryTraining.summary.fueling.proteinG,
      bodyWeightDeltaLb,
      bodyWeightPercentDelta,
    },
    recoveryAndLoad: {
      training: recoveryTraining.summary.training,
      wearable: recoveryTraining.summary.wearable,
      whoop: recoveryTraining.summary.whoop,
      fatigueSignals: recoveryTraining.summary.fatigueSignals,
    },
  };
}
