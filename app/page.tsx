import { redirect } from "next/navigation";
import { getSessionUser, hasCompletedOnboarding } from "@/lib/auth/session";
import { LandingWrapper } from "@/app/components/landing-wrapper";
import { prisma } from "@/lib/prisma";
import { addUtcDays, appTimeZone, displayDate, displayDateTime, kgToLb, localDateKey, yyyyMmDd } from "@/lib/dates";
import { InteractiveChart, NutritionDensityChart } from "@/app/components/interactive-chart";
import { AppFrame } from "@/app/components/app-frame";
import {
  EmptyState,
  MetricCard,
  MetricRing,
  Panel,
  SectionHeader,
  StatusPill,
} from "@/app/components/ui-primitives";
import { dailyWeightPoints } from "@/lib/weight";
import { generateRecommendationsAction } from "@/app/actions";
import { nextTrainingSplitAfterWorkoutTitle, splitFromWorkoutTitle } from "@/lib/training-split";
import { nutritionDateFromKey, nutritionDateKey } from "@/lib/nutrition";
import {
  hasRecoverySignal,
  mapOuraRecoveryMetric,
  mapWhoopRecoveryMetric,
  primaryWearableSource,
  recoveryDateKey,
  recoverySourceLabels,
} from "@/lib/recovery";
import { estimateAdaptiveMaintenance } from "@/lib/energy-maintenance";

function formatLb(kg?: number | null) {
  return kg ? `${kgToLb(kg).toFixed(1)} lb` : "--";
}

function formatLiftLb(kg?: number | null) {
  return kg ? `${Math.round(kgToLb(kg) / 5) * 5} lb` : "--";
}

function statusClass(value?: number | null) {
  if (value == null) return "neutral";
  if (value >= 67) return "good";
  if (value >= 34) return "warn";
  return "bad";
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function formatRate(rate?: number | null) {
  if (rate == null) return "--";
  const sign = rate > 0 ? "+" : "";
  return `${sign}${rate.toFixed(2)} lb/week`;
}

function trendTone(rate?: number | null) {
  if (rate == null) return "warn";
  if (Math.abs(rate) < 0.25) return "good";
  return rate > 0 ? "warn" : "bad";
}

function shortDate(date?: Date | null) {
  return date ? displayDate(date, { timeZone: appTimeZone }) : "--";
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) {
    return <LandingWrapper />;
  }
  if (!hasCompletedOnboarding(user)) {
    redirect("/onboarding");
  }

  const params = await searchParams;
  const today = nutritionDateFromKey(nutritionDateKey(new Date()));
  const monthStart = addUtcDays(today, -29);
  const nutritionWeekStart = addUtcDays(today, -7);
  const weekStart = addUtcDays(today, -6);
  const trainingStart = addUtcDays(today, -89);
  const wearableSource = primaryWearableSource(user.enabledModules);
  const recoveryLabels = recoverySourceLabels(wearableSource);

  const [nutrition, weights, whoop, oura, workouts, sets, recommendations] = await Promise.all([
    prisma.dailyNutrition.findMany({
      where: { userId: user.id, date: { gte: monthStart } },
      orderBy: { date: "asc" },
    }),
    prisma.bodyWeightLog.findMany({
      where: { userId: user.id, measuredAt: { gte: trainingStart }, source: { not: "whoop_body_measurement" } },
      orderBy: { measuredAt: "asc" },
    }),
    prisma.whoopDailyMetric.findMany({
      where: { userId: user.id, date: { gte: trainingStart } },
      orderBy: { date: "asc" },
    }),
    prisma.ouraDailyMetric.findMany({
      where: { userId: user.id, date: { gte: trainingStart } },
      orderBy: { date: "asc" },
    }),
    prisma.hevyWorkout.findMany({
      where: { userId: user.id },
      orderBy: { startTime: "desc" },
      take: 12,
    }),
    prisma.hevyExerciseSet.findMany({
      where: { userId: user.id, performedAt: { gte: trainingStart } },
      orderBy: { performedAt: "desc" },
      take: 400,
    }),
    prisma.exerciseRecommendation.findMany({ where: { userId: user.id, status: "active" }, orderBy: { createdAt: "desc" }, take: 60 }),
  ]);
  const recovery =
    wearableSource === "oura"
      ? oura.map(mapOuraRecoveryMetric)
      : wearableSource === "whoop"
        ? whoop.map(mapWhoopRecoveryMetric)
        : [];

  const dailyWeights = dailyWeightPoints(weights);
  const latestLoggedWeightKg = weights.at(-1)?.weightKg ?? null;
  const latestWorkout = workouts[0];
  const nextSplit = nextTrainingSplitAfterWorkoutTitle(latestWorkout?.title);
  const latestWearableWeight = [...recovery].reverse().find((item) => item.weightKg)?.weightKg ?? null;
  const latestWeightKg = latestLoggedWeightKg ?? dailyWeights.at(-1)?.weightKg ?? latestWearableWeight;
  const proteinGoal = latestWeightKg
    ? (user.proteinGoalG ?? Math.round(kgToLb(latestWeightKg) * user.proteinGoalPerLb))
    : user.bodyWeightLb
      ? (user.proteinGoalG ?? Math.round(user.bodyWeightLb * user.proteinGoalPerLb))
      : null;
  const todayNutrition = nutrition.find((day) => yyyyMmDd(day.date) === yyyyMmDd(today));
  const calorieProgress = ((todayNutrition?.calories ?? 0) / user.calorieGoal) * 100;
  const proteinProgress = proteinGoal ? ((todayNutrition?.proteinG ?? 0) / proteinGoal) * 100 : 0;
  const latestRecovery = [...recovery].reverse().find(hasRecoverySignal);
  const weeklyVolumeLb = sets
    .filter((set) => set.performedAt >= weekStart)
    .reduce((sum, set) => sum + kgToLb(set.volumeKg ?? 0), 0);
  const recentWorkouts = workouts.slice(0, 4);
  const nutritionByDate = new Map(nutrition.map((day) => [yyyyMmDd(day.date), day]));
  const nutritionPoints = Array.from({ length: 8 }, (_, index) => {
    const date = addUtcDays(nutritionWeekStart, index);
    const record = nutritionByDate.get(yyyyMmDd(date));
    return {
      label: yyyyMmDd(date),
      detail: record
        ? `${displayDate(date, { includeYear: true })}: ${record.calories.toLocaleString()} kcal, ${Math.round(record.proteinG)}g protein, ${Math.round(record.carbsG)}g carbs, ${Math.round(record.fatG)}g fat`
        : undefined,
      values: {
        calories: record?.calories ?? null,
        protein: record?.proteinG ?? null,
      },
    };
  });
  const weightPoints = dailyWeights.map((weight) => ({
    label: weight.date,
    values: { weight: weight.weightLb },
    detail: [
      `${displayDateTime(weight.measuredAt, { includeYear: true })}: ${weight.weightLb.toFixed(1)} lb`,
      weight.leanMassLb == null ? null : `${weight.leanMassLb.toFixed(1)} lb lean mass`,
      weight.fatPercent == null ? null : `${weight.fatPercent.toFixed(1)}% body fat`,
      weight.samples > 1 ? `${weight.samples} samples` : null,
    ].filter(Boolean).join(" / "),
  }));
  const maintenance = estimateAdaptiveMaintenance(nutrition, dailyWeights, today);
  const avgCalories = maintenance.averageCalories;
  const weightRate = maintenance.weightTrendLbPerWeek;
  const avgLoad = average(recovery.slice(-14).map((day) => day.loadScore ?? 0).filter(Boolean));
  const avgSleep = average(recovery.slice(-14).map((day) => day.sleepScore ?? 0).filter(Boolean));
  const energyNarrative =
    maintenance.kcal == null || weightRate == null || avgCalories == null
      ? "Track more calorie days and weigh-ins to estimate whether you are cutting, maintaining, or gaining."
      : weightRate > 0.25
        ? `Smoothed weight is gaining at ${formatRate(weightRate)} while you average ${Math.round(avgCalories).toLocaleString()} kcal/day.`
        : weightRate < -0.25
          ? `Smoothed weight is losing at ${formatRate(weightRate)} while you average ${Math.round(avgCalories).toLocaleString()} kcal/day.`
          : `Smoothed weight is stable near ${maintenance.kcal.toLocaleString()} kcal/day.`;
  const recoveryChartPoints = recovery.map((day) => ({
    label: recoveryDateKey(day),
    detail: `${displayDate(day.date, { includeYear: true })}: ${day.readinessScore == null ? "--" : `${Math.round(day.readinessScore)}% readiness`}, ${day.loadScore == null ? "--" : `${day.loadScore.toFixed(1)} ${recoveryLabels.loadLabel.toLowerCase()}`}`,
    values: {
      readiness: day.readinessScore ?? null,
      load: day.loadScore ?? null,
    },
  }));

  const exerciseMap = new Map<
    string,
    {
      title: string;
      sessions: Set<string>;
      bestOneRm: number;
      lastWeight: number | null;
      latestDate: Date | null;
      latestReps: number;
      latestSets: number;
    }
  >();
  for (const set of sets) {
    const key = set.exerciseTemplateId ?? set.exerciseTitle;
    const current = exerciseMap.get(key) ?? {
      title: set.exerciseTitle,
      sessions: new Set<string>(),
      bestOneRm: 0,
      lastWeight: null,
      latestDate: null,
      latestReps: 0,
      latestSets: 0,
    };
    current.sessions.add(localDateKey(set.performedAt));
    current.bestOneRm = Math.max(current.bestOneRm, set.estimatedOneRmKg ?? 0);
    if (!current.latestDate || set.performedAt > current.latestDate) {
      current.latestDate = set.performedAt;
      current.lastWeight = set.weightKg;
      current.latestReps = set.reps ?? 0;
      current.latestSets = 1;
    } else if (current.latestDate && localDateKey(set.performedAt) === localDateKey(current.latestDate)) {
      current.latestSets += 1;
      current.latestReps += set.reps ?? 0;
    }
    exerciseMap.set(key, current);
  }
  const topExercises = Array.from(exerciseMap.values())
    .sort((a, b) => b.sessions.size - a.sessions.size)
    .slice(0, 5);
  const matchingWorkout = workouts.find((workout) => splitFromWorkoutTitle(workout.title) === nextSplit) ?? workouts[0];
  const exerciseOrder = new Map<string, number>();
  for (const set of sets.filter((set) => set.workoutId === matchingWorkout?.id)) {
    const templateKey = set.exerciseTemplateId ?? set.exerciseTitle;
    exerciseOrder.set(templateKey, Math.min(exerciseOrder.get(templateKey) ?? Number.MAX_SAFE_INTEGER, set.exerciseIndex));
    exerciseOrder.set(set.exerciseTitle, Math.min(exerciseOrder.get(set.exerciseTitle) ?? Number.MAX_SAFE_INTEGER, set.exerciseIndex));
  }
  const orderedRecommendations = [...recommendations]
    .filter((rec) => rec.splitDay === nextSplit)
    .sort((a, b) => {
      const aOrder = exerciseOrder.get(a.exerciseTemplateId ?? a.exerciseTitle) ?? Number.MAX_SAFE_INTEGER;
      const bOrder = exerciseOrder.get(b.exerciseTemplateId ?? b.exerciseTitle) ?? Number.MAX_SAFE_INTEGER;
      return aOrder - bOrder || b.createdAt.getTime() - a.createdAt.getTime() || a.exerciseTitle.localeCompare(b.exerciseTitle);
    });
  const dedupedRecommendations = Array.from(
    orderedRecommendations.reduce((map, rec) => {
      const key = rec.exerciseTitle.toLowerCase().trim();
      if (!map.has(key)) map.set(key, rec);
      return map;
    }, new Map<string, (typeof orderedRecommendations)[number]>()),
  ).map(([, rec]) => rec);
  const primaryRecommendation = dedupedRecommendations[0];

  return (
    <AppFrame active="overview">
      <section className="overview-metrics">
        <MetricRing
          label="Calories"
          value={(todayNutrition?.calories ?? 0).toLocaleString()}
          goal={user.calorieGoal.toLocaleString()}
          progress={calorieProgress}
          accent="primary"
        />
        <MetricRing
          label="Protein"
          value={`${Math.round(todayNutrition?.proteinG ?? 0)}g`}
          goal={proteinGoal ? `${proteinGoal}g` : "--"}
          progress={proteinProgress}
          accent="secondary"
        />
        <MetricCard
          label={recoveryLabels.readinessLabel}
          value={latestRecovery?.readinessScore ? `${Math.round(latestRecovery.readinessScore)}%` : "--"}
          helper={latestRecovery?.hrvMs ? `${Math.round(latestRecovery.hrvMs)} ms HRV / ${latestRecovery.restingHeartRate ?? "--"} RHR` : `Use Sync Status for ${recoveryLabels.name}`}
          tone={statusClass(latestRecovery?.readinessScore) as "neutral" | "good" | "warn" | "bad"}
        />
        <MetricCard
          label="Current Weight"
          value={formatLb(latestWeightKg)}
          helper={`${formatRate(weightRate)} trend`}
          tone="blue"
        />
      </section>

      {params.notice ? <div className="toast success" role="status" aria-live="polite">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast" role="alert">{params.error}</div> : null}

      <section className="dashboard-grid">
        <section className="glass-card training-visual">
          <div className="training-visual-content">
            <div className="training-visual-title">
            <span className="session-badge">Next Session</span>
            <h2>{nextSplit === "Rest" ? "Recovery Day Protocol" : nextSplit}</h2>
            </div>
            <div className="training-visual-bottom">
              <div>
                <p className="eyebrow">Primary Lift</p>
                <div className="primary-lift-grid">
                  <div>
                    <strong>{primaryRecommendation?.exerciseTitle ?? topExercises[0]?.title ?? "No target generated"}</strong>
                    <span>
                      {primaryRecommendation
                        ? `${primaryRecommendation.targetSets} sets x ${primaryRecommendation.targetRepsMin}-${primaryRecommendation.targetRepsMax} reps`
                        : "Use Sync Status, then calculate targets"}
                    </span>
                  </div>
                  <div className="target-load">
                    <b>{primaryRecommendation?.targetWeightKg ? formatLiftLb(primaryRecommendation.targetWeightKg) : "--"}</b>
                    <small>Target load</small>
                  </div>
                </div>
                <p className="quote-callout">
                  {latestRecovery?.readinessScore && latestRecovery.readinessScore >= 67
                    ? `Readiness is ${Math.round(latestRecovery.readinessScore)}%. Today is a strong window to push progressive overload.`
                    : latestRecovery?.readinessScore
                      ? `Readiness is ${Math.round(latestRecovery.readinessScore)}%. Keep the session precise and watch fatigue.`
                      : recoveryLabels.noWearableCopy}
                </p>
              </div>
              <div>
                <p className="eyebrow">Recent Hevy Activity</p>
                <div className="table-list">
                  {recentWorkouts.slice(0, 3).map((workout) => (
                    <div className="compact-row" key={workout.id}>
                      <strong>{workout.title}</strong>
                      <span>{shortDate(workout.startTime)}</span>
                    </div>
                  ))}
                  {!recentWorkouts.length ? <p className="muted">No workouts synced yet.</p> : null}
                </div>
              </div>
            </div>
          </div>
        </section>

        <Panel
          eyebrow="Analytics"
          title="Maintenance Estimate"
          className="span-4"
          meta={<StatusPill tone={trendTone(weightRate) as "good" | "warn" | "bad"}>{formatRate(weightRate)}</StatusPill>}
        >
          <div className="maintenance-card">
            <span>Recommended Maintenance</span>
            <strong>{maintenance.kcal ? maintenance.kcal.toLocaleString() : "--"} kcal</strong>
            <small>{maintenance.confidence} confidence from recent weight + calories</small>
          </div>
          <p className="muted">{energyNarrative}</p>
          <div className="table-list">
            <div className="compact-row">
              <span>Avg {recoveryLabels.loadLabel}</span>
              <b>{avgLoad ? avgLoad.toFixed(1) : "--"}</b>
            </div>
            <div className="compact-row">
              <span>Avg {recoveryLabels.sleepLabel}</span>
              <b className="secondary-text">{avgSleep ? `${Math.round(avgSleep)}%` : "--"}</b>
            </div>
          </div>
        </Panel>

        <Panel eyebrow={recoveryLabels.dynamicsEyebrow} title={recoveryLabels.dynamicsTitle} className="span-4">
          <InteractiveChart
            title={recoveryLabels.dynamicsChartTitle}
            points={recoveryChartPoints}
            defaultRangeDays={7}
            series={[
              { key: "readiness", label: "Readiness", color: "#4edea3", unit: "%", domain: [0, 100] },
              { key: "load", label: recoveryLabels.loadLabel, color: "#b4c5ff", decimals: 1, domain: wearableSource === "oura" ? [0, 100] : [0, 21] },
            ]}
          />
        </Panel>

        <Panel
          eyebrow="Nutrition Density"
          title="Daily Intake Log"
          className="span-4"
        >
          <NutritionDensityChart
            points={nutritionPoints}
            calorieGoal={user.calorieGoal}
            proteinGoal={proteinGoal ?? undefined}
            title="Daily intake density"
            defaultRangeDays={7}
            excludeCurrentDayFromSummary
          />
        </Panel>

        <Panel eyebrow="Mass Trend" title="7-Day Moving Avg" className="span-4" meta={<StatusPill tone="blue">{formatLb(latestWeightKg)}</StatusPill>}>
          {weightPoints.length > 1 ? (
            <InteractiveChart
              title="Bodyweight trend"
              points={weightPoints}
              series={[{ key: "weight", label: "Bodyweight", color: "#b4c5ff", unit: "lb", decimals: 1, zeroBaseline: false, yAxisStep: 2, yAxisDecimals: 0 }]}
            />
          ) : (
            <EmptyState title="Historical weight needs import" detail="Sync Hevy body measurements or import simple date/weight CSV history.">
              <a className="button secondary" href="/settings#weight-import">
                <span className="material-symbols-outlined" aria-hidden="true">scale</span>
                Import Weight CSV
              </a>
            </EmptyState>
          )}
        </Panel>

        <Panel
          className="span-8"
          title="Active Progressive Targets"
          meta={
            <form action={generateRecommendationsAction}>
              <button className="ghost-button" type="submit">Recalculate</button>
            </form>
          }
        >
          <SectionHeader eyebrow="Next workout" title={nextSplit} />
          <div className="target-list">
            {dedupedRecommendations.slice(0, 5).map((rec) => (
              <article className="target-card" key={rec.id}>
                <div>
                  <strong>{rec.exerciseTitle}</strong>
                  <span>{rec.rationale}</span>
                </div>
                <div className="target-prescription">
                  <b>{rec.targetWeightKg ? formatLiftLb(rec.targetWeightKg) : "Bodyweight"}</b>
                  <small>
                    {rec.targetSets} x {rec.targetRepsMin}-{rec.targetRepsMax}
                  </small>
                </div>
              </article>
            ))}
            {!dedupedRecommendations.length ? (
              <EmptyState title="No targets yet" detail="Use the sidebar sync button, then recalculate exercise-level targets." />
            ) : null}
          </div>
        </Panel>
      </section>
    </AppFrame>
  );
}
