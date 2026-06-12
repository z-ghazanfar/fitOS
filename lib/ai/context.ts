import { IntegrationProvider } from "@prisma/client";
import { analyzeCoachSignals } from "@/lib/ai/coach-analysis";
import { getOrCreateCoachProfile } from "@/lib/ai/coach-profile";
import { addUtcDays, kgToLb, localDateKey, startOfUtcDay, yyyyMmDd } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

const allowedWindows = [7, 14, 30, 60, 90] as const;

type MetricPoint = {
  date: string;
  recoveryScore: number | null;
  hrvMs: number | null;
  restingHeartRate: number | null;
  strain: number | null;
  sleepPerformance: number | null;
  sleepHours: number | null;
};

type Numeric = number | null | undefined;
type ProgressStatus = "progressing" | "stagnating" | "regressing" | "insufficient_data";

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

function metricPoint(day: {
  date: Date;
  recoveryScore: number | null;
  hrvMs: number | null;
  restingHeartRate: number | null;
  strain: number | null;
  sleepPerformance: number | null;
  sleepSeconds: number | null;
}): MetricPoint {
  return {
    date: yyyyMmDd(day.date),
    recoveryScore: round(day.recoveryScore, 0),
    hrvMs: round(day.hrvMs, 0),
    restingHeartRate: day.restingHeartRate,
    strain: round(day.strain, 1),
    sleepPerformance: round(day.sleepPerformance, 0),
    sleepHours: day.sleepSeconds == null ? null : round(day.sleepSeconds / 3600, 1),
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

function classifyProgress(args: {
  exposureCount: number;
  firstE1rm: number | null;
  latestE1rm: number | null;
  firstVolume: number;
  latestVolume: number;
}): ProgressStatus {
  if (args.exposureCount < 2 || args.firstE1rm == null || args.latestE1rm == null) {
    return "insufficient_data";
  }
  const e1rmChange = percentDelta(args.latestE1rm, args.firstE1rm) ?? 0;
  const volumeChange = percentDelta(args.latestVolume, args.firstVolume) ?? 0;
  if (e1rmChange >= 2 || (e1rmChange >= 0 && volumeChange >= 10)) return "progressing";
  if (e1rmChange <= -4 || volumeChange <= -25) return "regressing";
  return "stagnating";
}

function signalFromStatus(statuses: string[]) {
  if (statuses.includes("regressing")) return "possible_regression";
  if (statuses.includes("stagnating")) return "possible_stagnation";
  if (statuses.includes("progressing")) return "progressing";
  return "insufficient_data";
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
  const [user, providers, dataFreshness, latestWhoop, recentWhoop, recentNutrition, recentWeights, workouts, sets] =
    await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { calorieGoal: true, proteinGoalPerLb: true, bodyWeightLb: true },
      }),
      connectedProviders(userId),
      freshness(userId),
      prisma.whoopDailyMetric.findFirst({ where: { userId }, orderBy: { date: "desc" } }),
      prisma.whoopDailyMetric.findMany({ where: { userId, date: { gte: start14 } }, orderBy: { date: "asc" } }),
      prisma.dailyNutrition.findMany({ where: { userId, date: { gte: start14 } }, orderBy: { date: "asc" } }),
      prisma.bodyWeightLog.findMany({
        where: { userId, measuredAt: { gte: start30 }, source: { not: "whoop_body_measurement" } },
        orderBy: { measuredAt: "asc" },
      }),
      prisma.hevyWorkout.findMany({ where: { userId, startTime: { gte: start30 } }, orderBy: { startTime: "desc" } }),
      prisma.hevyExerciseSet.findMany({ where: { userId, performedAt: { gte: start30 } }, orderBy: { performedAt: "asc" } }),
    ]);

  const totalVolumeLb = sum(sets.map((set) => (set.volumeKg == null ? null : kgToLb(set.volumeKg))));
  const latestWeight = recentWeights.at(-1);
  const firstWeight = recentWeights[0];
  const latestNutrition = recentNutrition.at(-1);
  const latestWorkout = workouts[0];

  return {
    advisory: "Fitness coaching context only. Do not treat this as medical advice.",
    dataFreshness,
    connectedProviders: providers,
    profile: {
      calorieGoal: user.calorieGoal,
      proteinGoalPerLb: user.proteinGoalPerLb,
      bodyWeightLb: user.bodyWeightLb,
    },
    latest: {
      whoop: latestWhoop ? metricPoint(latestWhoop) : null,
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
        recovery: trendSummary(recentWhoop, (day) => day.recoveryScore, 0),
        hrvMs: trendSummary(recentWhoop, (day) => day.hrvMs, 0),
        restingHeartRate: trendSummary(recentWhoop, (day) => day.restingHeartRate, 0),
        strain: trendSummary(recentWhoop, (day) => day.strain, 1),
        sleepPerformance: trendSummary(recentWhoop, (day) => day.sleepPerformance, 0),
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
      !providers.includes(IntegrationProvider.WHOOP) ? "WHOOP is not connected." : null,
      !providers.includes(IntegrationProvider.HEVY) ? "Hevy is not connected." : null,
      recentWhoop.length < 7 ? "Less than 7 recent WHOOP days are available." : null,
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
        return {
          date,
          workoutTitle: sessionSets[0]?.workoutTitle ?? null,
          setCount: sessionSets.length,
          volumeLb: round(volumeLb, 0),
          averageReps: round(average(sessionSets.map((set) => set.reps)), 1),
          ...bestSetSummary(sessionSets),
        };
      });
      const first = sessions[0];
      const latest = sessions.at(-1);
      const firstE1rm = first?.estimatedOneRmLb ?? null;
      const latestE1rm = latest?.estimatedOneRmLb ?? null;
      const status = classifyProgress({
        exposureCount: sessions.length,
        firstE1rm,
        latestE1rm,
        firstVolume: first?.volumeLb ?? 0,
        latestVolume: latest?.volumeLb ?? 0,
      });

      return {
        exerciseKey: key,
        exerciseTitle: exerciseSets[0]?.exerciseTitle ?? key,
        splitHint: exerciseSets.at(-1)?.workoutTitle ?? null,
        exposureCount: sessions.length,
        frequencyPerWeek: round((sessions.length / windowDays) * 7, 2),
        status,
        changes: {
          estimatedOneRmDeltaLb: delta(latestE1rm, firstE1rm, 0),
          estimatedOneRmPercentDelta: percentDelta(latestE1rm, firstE1rm),
          volumeDeltaLb: delta(latest?.volumeLb, first?.volumeLb, 0),
          volumePercentDelta: percentDelta(latest?.volumeLb, first?.volumeLb),
        },
        firstSession: first ?? null,
        latestSession: latest ?? null,
        recentSessions: sessions.slice(-5),
      };
    })
    .sort((a, b) => {
      const order = { progressing: 0, stagnating: 1, regressing: 2, insufficient_data: 3 } as const;
      return order[a.status] - order[b.status] || b.exposureCount - a.exposureCount;
    });

  const statuses = exercises.map((exercise) => exercise.status);
  return {
    advisory: "Progression is a deterministic summary for an external coach to interpret.",
    dataFreshness: await freshness(userId),
    windowDays,
    summary: {
      exerciseCount: exercises.length,
      progressing: statuses.filter((status) => status === "progressing").length,
      stagnating: statuses.filter((status) => status === "stagnating").length,
      regressing: statuses.filter((status) => status === "regressing").length,
      insufficientData: statuses.filter((status) => status === "insufficient_data").length,
      overallSignal: signalFromStatus(statuses),
    },
    exercises,
  };
}

export async function getAiRecoveryTraining(userId: string, windowDays: number) {
  const start = startOfUtcDay(addUtcDays(new Date(), -windowDays));
  const [whoop, workouts, sets, nutrition, weights] = await Promise.all([
    prisma.whoopDailyMetric.findMany({ where: { userId, date: { gte: start } }, orderBy: { date: "asc" } }),
    prisma.hevyWorkout.findMany({ where: { userId, startTime: { gte: start } }, orderBy: { startTime: "asc" } }),
    prisma.hevyExerciseSet.findMany({ where: { userId, performedAt: { gte: start } }, orderBy: { performedAt: "asc" } }),
    prisma.dailyNutrition.findMany({ where: { userId, date: { gte: start } }, orderBy: { date: "asc" } }),
    prisma.bodyWeightLog.findMany({
      where: { userId, measuredAt: { gte: start }, source: { not: "whoop_body_measurement" } },
      orderBy: { measuredAt: "asc" },
    }),
  ]);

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

  const days = whoop.map((day) => {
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

  const lowRecoveryHighLoadDays = days.filter((day) => (day.recoveryScore ?? 100) < 34 && (day.strain ?? 0) >= 14);
  const highStrainLowSleepDays = days.filter((day) => (day.strain ?? 0) >= 16 && (day.sleepPerformance ?? 100) < 70);
  const latestWeight = weights.at(-1);
  const firstWeight = weights[0];

  return {
    advisory: "Use this to reason about readiness, fatigue, training load, and fueling. It is not medical advice.",
    dataFreshness: await freshness(userId),
    windowDays,
    summary: {
      training: {
        workoutCount: workouts.length,
        trainingDays: new Set(workouts.map((workout) => localDateKey(workout.startTime))).size,
        totalVolumeLb: round(sum(sets.map((set) => (set.volumeKg == null ? null : kgToLb(set.volumeKg)))), 0),
      },
      whoop: {
        recovery: trendSummary(whoop, (day) => day.recoveryScore, 0),
        hrvMs: trendSummary(whoop, (day) => day.hrvMs, 0),
        restingHeartRate: trendSummary(whoop, (day) => day.restingHeartRate, 0),
        strain: trendSummary(whoop, (day) => day.strain, 1),
        sleepPerformance: trendSummary(whoop, (day) => day.sleepPerformance, 0),
      },
      fueling: {
        calories: trendSummary(nutrition, (day) => day.calories, 0),
        proteinG: trendSummary(nutrition, (day) => day.proteinG, 0),
        bodyWeightDeltaLb: latestWeight && firstWeight ? round(kgToLb(latestWeight.weightKg - firstWeight.weightKg), 1) : null,
      },
      fatigueSignals: {
        lowRecoveryHighLoadDayCount: lowRecoveryHighLoadDays.length,
        highStrainLowSleepDayCount: highStrainLowSleepDays.length,
        signal:
          lowRecoveryHighLoadDays.length >= 3 || highStrainLowSleepDays.length >= 3
            ? "fatigue_risk"
            : workouts.length < Math.max(2, windowDays / 14)
              ? "low_training_exposure"
              : "no_clear_fatigue_signal",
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
    advisory: "Compacted workout history for external AI coaching.",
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
      select: { calorieGoal: true, proteinGoalPerLb: true, bodyWeightLb: true },
    }),
    getAiProgression(userId, windowDays),
    getAiRecoveryTraining(userId, windowDays),
    prisma.bodyWeightLog.findMany({
      where: { userId, measuredAt: { gte: start }, source: { not: "whoop_body_measurement" } },
      orderBy: { measuredAt: "asc" },
    }),
  ]);

  const proteinGoal =
    user.bodyWeightLb == null ? null : Math.round(user.bodyWeightLb * user.proteinGoalPerLb);
  const firstWeight = weights[0];
  const latestWeight = weights.at(-1);
  const bodyWeightDeltaLb =
    firstWeight && latestWeight ? round(kgToLb(latestWeight.weightKg - firstWeight.weightKg), 1) : recoveryTraining.summary.fueling.bodyWeightDeltaLb;
  const bodyWeightPercentDelta =
    bodyWeightDeltaLb == null || firstWeight == null || firstWeight.weightKg === 0
      ? null
      : round((bodyWeightDeltaLb / kgToLb(firstWeight.weightKg)) * 100, 1);
  const analysis = analyzeCoachSignals({
    windowDays,
    workoutCount: recoveryTraining.summary.training.workoutCount,
    progressingExercises: progression.summary.progressing,
    stalledExercises: progression.summary.stagnating,
    regressingExercises: progression.summary.regressing,
    insufficientExercises: progression.summary.insufficientData,
    bodyWeightDeltaLb,
    bodyWeightPercentDelta,
    calorieAverage: recoveryTraining.summary.fueling.calories.recentAverage,
    calorieGoal: user.calorieGoal,
    proteinAverage: recoveryTraining.summary.fueling.proteinG.recentAverage,
    proteinGoal,
    lowRecoveryHighLoadDays: recoveryTraining.summary.fatigueSignals.lowRecoveryHighLoadDayCount,
    highStrainLowSleepDays: recoveryTraining.summary.fatigueSignals.highStrainLowSleepDayCount,
    recoveryDelta: recoveryTraining.summary.whoop.recovery.delta,
    hrvDelta: recoveryTraining.summary.whoop.hrvMs.delta,
    restingHeartRateDelta: recoveryTraining.summary.whoop.restingHeartRate.delta,
  });

  return {
    advisory: "Coaching report for an external AI. It is fitness guidance context, not medical advice.",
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
    verdict: analysis.verdict,
    confidence: analysis.confidence,
    evidence: analysis.evidence,
    cautions: analysis.cautions,
    interpretationRules: [
      "Judge gym progress over repeated exposures across 3-5 weeks, not one bad session.",
      "Use bodyweight as a guardrail for the physique goal, not the primary target.",
      "Treat falling performance plus low intake or fast weight loss as possible under-fueling.",
      "Treat falling performance plus poor recovery, HRV, RHR, sleep, or high strain as possible fatigue limitation.",
    ],
    performance: {
      summary: progression.summary,
      mostImportantExercises: progression.exercises
        .filter((exercise) => exercise.status !== "insufficient_data")
        .slice(0, 10),
    },
    nutritionAndBodyweight: {
      calorieGoal: user.calorieGoal,
      proteinGoal,
      calories: recoveryTraining.summary.fueling.calories,
      proteinG: recoveryTraining.summary.fueling.proteinG,
      bodyWeightDeltaLb,
      bodyWeightPercentDelta,
    },
    recoveryAndLoad: {
      training: recoveryTraining.summary.training,
      whoop: recoveryTraining.summary.whoop,
      fatigueSignals: recoveryTraining.summary.fatigueSignals,
    },
    suggestedFollowUpActions: [
      "Ask for workout details if a specific exercise looks stalled.",
      "Discuss whether to update the coach profile if the current goal no longer matches the trend.",
      "Avoid changing calories from a single poor workout unless multi-week trend evidence supports it.",
    ],
  };
}
