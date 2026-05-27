import { IntegrationProvider } from "@prisma/client";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, kgToLb, startOfUtcDay, yyyyMmDd } from "@/lib/dates";
import { InteractiveChart } from "@/app/components/interactive-chart";
import { AppFrame } from "@/app/components/app-frame";
import { EmptyState, MetricCard, PageHeader, Panel, ProgressBar, StatusPill } from "@/app/components/ui-primitives";
import { dailyWeightPoints, weeklyWeightRateLb } from "@/lib/weight";
import {
  generateRecommendationsAction,
  runHevyIncrementalAction,
} from "@/app/actions";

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

function ringStyle(value: number, max: number, color: string) {
  const degrees = Math.min(Math.max(value / max, 0), 1) * 360;
  return {
    background: `conic-gradient(${color} ${degrees}deg, rgba(255,255,255,0.1) ${degrees}deg)`,
  };
}

function splitFromTitle(title?: string | null) {
  const split = ["Push 1", "Pull 1", "Arms", "Legs", "Rest", "Push 2", "Pull 2"];
  const normalized = title?.toLowerCase() ?? "";
  const index = split.findIndex((day) => normalized.includes(day.toLowerCase()));
  return index === -1 ? "Push 1" : split[(index + 1) % split.length];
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

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const today = startOfUtcDay(new Date());
  const monthStart = addUtcDays(today, -29);
  const trainingStart = addUtcDays(today, -89);

  const [nutrition, weights, whoop, workouts, sets, recommendations, integrations] = await Promise.all([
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
    prisma.hevyWorkout.findMany({
      where: { userId: user.id },
      orderBy: { startTime: "desc" },
      take: 8,
    }),
    prisma.hevyExerciseSet.findMany({
      where: { userId: user.id, performedAt: { gte: trainingStart } },
      orderBy: { performedAt: "desc" },
      take: 400,
    }),
    prisma.exerciseRecommendation.findMany({
      where: { userId: user.id, status: "active" },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.integrationToken.findMany({ where: { userId: user.id } }),
  ]);

  const connected = new Set(integrations.map((integration) => integration.provider));
  const dailyWeights = dailyWeightPoints(weights);
  const latestWhoopWeight = [...whoop].reverse().find((item) => item.weightKg)?.weightKg ?? null;
  const latestWeightKg = dailyWeights.at(-1)?.weightKg ?? latestWhoopWeight;
  const proteinGoal = latestWeightKg
    ? Math.round(kgToLb(latestWeightKg) * user.proteinGoalPerLb)
    : user.bodyWeightLb
      ? Math.round(user.bodyWeightLb * user.proteinGoalPerLb)
      : null;
  const todayNutrition = nutrition.find((day) => yyyyMmDd(day.date) === yyyyMmDd(today));
  const calorieAdherence = nutrition.filter(
    (day) => day.calories >= user.calorieGoal * 0.9 && day.calories <= user.calorieGoal * 1.1,
  ).length;
  const proteinAdherence = proteinGoal
    ? nutrition.filter((day) => day.proteinG >= proteinGoal).length
    : 0;
  const latestWhoop = [...whoop].reverse().find((day) => day.recoveryScore || day.strain || day.sleepPerformance);
  const nextSplit = recommendations[0]?.splitDay ?? splitFromTitle(workouts[0]?.title);
  const weeklyVolumeLb = sets
    .filter((set) => set.performedAt >= addUtcDays(today, -6))
    .reduce((sum, set) => sum + kgToLb(set.volumeKg ?? 0), 0);
  const recentWorkouts = workouts.slice(0, 4);
  const latestWorkout = workouts[0];

  const nutritionByDate = new Map(nutrition.map((day) => [yyyyMmDd(day.date), day]));
  const nutritionPoints = Array.from({ length: 30 }, (_, index) => {
    const date = addUtcDays(monthStart, index);
    const record = nutritionByDate.get(yyyyMmDd(date));
    return {
      label: yyyyMmDd(date),
      values: {
        calories: record?.calories ?? null,
        protein: record?.proteinG ?? null,
      },
    };
  });
  const weightPoints = dailyWeights.map((weight) => ({
    label: weight.date,
    values: { weight: weight.weightLb },
    detail: `${weight.weightLb.toFixed(1)} lb on ${weight.date}${weight.samples > 1 ? ` (${weight.samples} samples)` : ""}`,
  }));
  const recentNutrition = nutrition.filter((day) => day.calories > 0).slice(-14);
  const avgCalories = average(recentNutrition.map((day) => day.calories));
  const weightRate = weeklyWeightRateLb(dailyWeights);
  const estimatedDailySurplus = weightRate == null ? null : Math.round((weightRate * 3500) / 7);
  const impliedMaintenance = avgCalories == null || estimatedDailySurplus == null ? null : Math.round(avgCalories - estimatedDailySurplus);
  const energyNarrative =
    weightRate == null || avgCalories == null
      ? "Track more calorie days and weigh-ins to estimate whether you are cutting, maintaining, or gaining."
      : weightRate > 0.25
        ? `Gaining at ${formatRate(weightRate)} while averaging ${Math.round(avgCalories).toLocaleString()} kcal/day.`
        : weightRate < -0.25
          ? `Losing at ${formatRate(weightRate)} while averaging ${Math.round(avgCalories).toLocaleString()} kcal/day.`
          : `Weight is roughly stable near ${Math.round(avgCalories).toLocaleString()} kcal/day.`;
  const whoopChartPoints = whoop.map((day) => ({
    label: yyyyMmDd(day.date),
    values: {
      recovery: day.recoveryScore ?? null,
      strain: day.strain ?? null,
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
    current.sessions.add(yyyyMmDd(set.performedAt));
    current.bestOneRm = Math.max(current.bestOneRm, set.estimatedOneRmKg ?? 0);
    if (!current.latestDate || set.performedAt > current.latestDate) {
      current.latestDate = set.performedAt;
      current.lastWeight = set.weightKg;
      current.latestReps = set.reps ?? 0;
      current.latestSets = 1;
    } else if (current.latestDate && yyyyMmDd(set.performedAt) === yyyyMmDd(current.latestDate)) {
      current.latestSets += 1;
      current.latestReps += set.reps ?? 0;
    }
    exerciseMap.set(key, current);
  }
  const topExercises = Array.from(exerciseMap.values())
    .sort((a, b) => b.sessions.size - a.sessions.size)
    .slice(0, 5);

  return (
    <AppFrame active="overview">
        <PageHeader
          eyebrow="Today"
          title={nextSplit === "Rest" ? "Recovery day protocol" : `${nextSplit} command brief`}
          description="Calories, protein, recovery, training load, and bodyweight trend combined into one decision layer."
          variant="overview"
        >
          <div className="hero-stack">
            <div className="command-metric">
              <span>Energy status</span>
              <strong>{formatRate(weightRate)}</strong>
              <small>{energyNarrative}</small>
            </div>
            <div className="readiness-strip">
              <div className="readiness-ring">
                <span className="ring" style={ringStyle(latestWhoop?.sleepPerformance ?? 0, 100, "#8fd3ff")} />
                <div><b>Sleep</b><small>{latestWhoop?.sleepPerformance ? `${Math.round(latestWhoop.sleepPerformance)}%` : "--"}</small></div>
              </div>
              <div className="readiness-ring">
                <span className="ring" style={ringStyle(latestWhoop?.recoveryScore ?? 0, 100, "#43e68f")} />
                <div><b>Recovery</b><small>{latestWhoop?.recoveryScore ? `${Math.round(latestWhoop.recoveryScore)}%` : "--"}</small></div>
              </div>
            </div>
          </div>
        </PageHeader>

        {params.notice ? <div className="toast success">{params.notice}</div> : null}
        {params.error ? <div className="toast error-toast">{params.error}</div> : null}

        <section className="metric-grid">
          <MetricCard label="Calories" value={(todayNutrition?.calories ?? 0).toLocaleString()} helper={`${user.calorieGoal.toLocaleString()} kcal target`} tone="orange">
            <ProgressBar tone="orange" value={((todayNutrition?.calories ?? 0) / user.calorieGoal) * 100} />
          </MetricCard>
          <MetricCard label="Protein" value={`${Math.round(todayNutrition?.proteinG ?? 0)}g`} helper={proteinGoal ? `${proteinGoal}g target` : "Add weight to calculate target"} tone="blue">
            <ProgressBar tone="blue" value={proteinGoal ? ((todayNutrition?.proteinG ?? 0) / proteinGoal) * 100 : 0} />
          </MetricCard>
          <MetricCard label="Weight" value={formatLb(latestWeightKg)} helper={weights.length ? `${dailyWeights.length} days, ${weights.length} samples` : "Apple Health sync ready"} tone="blue" />
          <MetricCard label="Recovery" value={latestWhoop?.recoveryScore ? `${Math.round(latestWhoop.recoveryScore)}%` : "--"} helper={latestWhoop?.hrvMs ? `${Math.round(latestWhoop.hrvMs)} ms HRV${latestWhoop?.restingHeartRate ? ` / ${latestWhoop.restingHeartRate} RHR` : ""}` : "Run WHOOP backfill"} tone={statusClass(latestWhoop?.recoveryScore) as "neutral" | "good" | "warn" | "bad"} />
        </section>

        <section className="content-grid">
          <Panel eyebrow="Next workout" title={nextSplit} className="training-panel" meta={
              <form action={generateRecommendationsAction}>
                <button className="ghost-button" type="submit">Recalculate</button>
              </form>
            }>
            <div className="target-list">
              {recommendations.slice(0, 6).map((rec) => (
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
              {!recommendations.length ? (
                <EmptyState title="No targets yet" detail="Run the Hevy backfill from Settings, then recalculate to generate exercise-level targets." />
              ) : null}
            </div>
          </Panel>

          <Panel eyebrow="Exercise progress" title="Most trained lifts" meta={<StatusPill tone="orange">{Math.round(weeklyVolumeLb).toLocaleString()} lb this week</StatusPill>}>
            <div className="exercise-list">
              {topExercises.map((exercise) => (
                <div className="exercise-row" key={exercise.title}>
                  <div>
                    <strong>{exercise.title}</strong>
                    <span>
                      {exercise.sessions.size} sessions / last: {exercise.latestSets} sets, {exercise.latestReps} reps
                    </span>
                  </div>
                  <b>{exercise.bestOneRm ? `${formatLiftLb(exercise.bestOneRm)} e1RM` : formatLiftLb(exercise.lastWeight)}</b>
                </div>
              ))}
              {!topExercises.length ? <p className="muted">No Hevy set data yet.</p> : null}
            </div>
          </Panel>

          <Panel eyebrow="Nutrition" title="Calories and protein" className="wide" meta={<StatusPill>{calorieAdherence}/30 calorie days, {proteinAdherence}/30 protein days</StatusPill>}>
            <InteractiveChart
              title="Calories and protein"
              points={nutritionPoints}
              series={[
                { key: "calories", label: "Calories", color: "#ff8a3d", unit: "kcal", goal: user.calorieGoal },
                { key: "protein", label: "Protein", color: "#7aa7ff", unit: "g", goal: proteinGoal ?? undefined },
              ]}
            />
          </Panel>

          <Panel eyebrow="WHOOP" title="Recovery and strain" className="wide" meta={<StatusPill>{whoop.length} stored</StatusPill>}>
            <InteractiveChart
              title="WHOOP recovery and strain"
              points={whoopChartPoints}
              defaultRangeDays={7}
              series={[
                { key: "recovery", label: "Recovery", color: "#39d98a", unit: "%", domain: [0, 100] },
                { key: "strain", label: "Strain", color: "#13a8ff", decimals: 1, domain: [0, 21] },
              ]}
            />
          </Panel>

          <Panel eyebrow="Bodyweight" title="Weight trend" meta={<StatusPill tone="blue">{formatLb(latestWeightKg)}</StatusPill>}>
            {weightPoints.length > 1 ? (
              <InteractiveChart
                title="Bodyweight trend"
                points={weightPoints}
                series={[{ key: "weight", label: "Bodyweight", color: "#7aa7ff", unit: "lb", decimals: 1, zeroBaseline: false }]}
              />
            ) : (
              <EmptyState title="Historical weight needs import" detail="WHOOP only exposes the current body measurement. Import Apple Health or Renpho history in Settings." />
            )}
          </Panel>

          <Panel eyebrow="Energy balance" title="Weight vs calories" meta={<StatusPill tone={trendTone(weightRate) as "good" | "warn" | "bad"}>{formatRate(weightRate)}</StatusPill>}>
            <div className="insight-grid">
              <div>
                <span>Avg calories</span>
                <strong>{avgCalories ? Math.round(avgCalories).toLocaleString() : "--"}</strong>
                <small>logged days, last 14</small>
              </div>
              <div>
                <span>Implied maintenance</span>
                <strong>{impliedMaintenance ? impliedMaintenance.toLocaleString() : "--"}</strong>
                <small>based on weight rate</small>
              </div>
            </div>
            <p className="muted insight-copy">
              {weightRate == null || avgCalories == null
                ? "Track more calorie days and weigh-ins to estimate whether you are cutting, maintaining, or gaining."
                : weightRate > 0.25
                  ? `You are gaining while averaging about ${Math.round(avgCalories).toLocaleString()} kcal/day.`
                  : weightRate < -0.25
                    ? `You are losing while averaging about ${Math.round(avgCalories).toLocaleString()} kcal/day.`
                    : `Your weight is roughly stable near ${Math.round(avgCalories).toLocaleString()} kcal/day.`}
            </p>
          </Panel>

          <Panel eyebrow="Recent sessions" title="Hevy workouts" meta={<StatusPill>{latestWorkout ? yyyyMmDd(latestWorkout.startTime) : "None"}</StatusPill>}>
            <div className="session-list">
              {recentWorkouts.map((workout) => (
                <div className="session-row" key={workout.id}>
                  <div>
                    <strong>{workout.title}</strong>
                    <span>{yyyyMmDd(workout.startTime)}</span>
                  </div>
                  <b>{workout.endTime ? `${Math.round((+workout.endTime - +workout.startTime) / 60000)} min` : "--"}</b>
                </div>
              ))}
              {!recentWorkouts.length ? <p className="muted">No workouts synced yet.</p> : null}
            </div>
          </Panel>

          <Panel eyebrow="Connections" title="Sync health">
            <div className="connection-list">
              <span className={`connection-pill ${connected.has(IntegrationProvider.WHOOP) ? "on" : ""}`}>WHOOP</span>
              <span className={`connection-pill ${connected.has(IntegrationProvider.HEVY) ? "on" : ""}`}>Hevy</span>
              <span className="connection-pill on">GPT Action</span>
            </div>
            <div className="sync-actions">
              <form action={runHevyIncrementalAction}>
                <button className="ghost-button" type="submit">
                  Sync Hevy
                </button>
              </form>
            </div>
          </Panel>
        </section>
    </AppFrame>
  );
}
