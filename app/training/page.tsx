import { AppFrame } from "@/app/components/app-frame";
import { EmptyState, PageHeader, Panel, StatusPill } from "@/app/components/ui-primitives";
import {
  generateRecommendationsAction,
  runHevyIncrementalAction,
} from "@/app/actions";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, kgToLb, startOfUtcDay, yyyyMmDd } from "@/lib/dates";

function formatLiftLb(kg?: number | null) {
  return kg ? `${Math.round(kgToLb(kg) / 5) * 5} lb` : "--";
}

function splitFromTitle(title?: string | null) {
  const split = ["Push 1", "Pull 1", "Arms", "Legs", "Rest", "Push 2", "Pull 2"];
  const normalized = title?.toLowerCase() ?? "";
  const index = split.findIndex((day) => normalized.includes(day.toLowerCase()));
  return index === -1 ? "Push 1" : split[(index + 1) % split.length];
}

export default async function TrainingPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const today = startOfUtcDay(new Date());
  const trainingStart = addUtcDays(today, -89);

  const [workouts, sets, recommendations] = await Promise.all([
    prisma.hevyWorkout.findMany({ where: { userId: user.id }, orderBy: { startTime: "desc" }, take: 12 }),
    prisma.hevyExerciseSet.findMany({
      where: { userId: user.id, performedAt: { gte: trainingStart } },
      orderBy: { performedAt: "desc" },
      take: 500,
    }),
    prisma.exerciseRecommendation.findMany({
      where: { userId: user.id, status: "active" },
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
  ]);

  const nextSplit = recommendations[0]?.splitDay ?? splitFromTitle(workouts[0]?.title);
  const weeklyVolumeLb = sets
    .filter((set) => set.performedAt >= addUtcDays(today, -6))
    .reduce((sum, set) => sum + kgToLb(set.volumeKg ?? 0), 0);
  const lastWorkout = workouts[0];
  const exerciseMap = new Map<
    string,
    { title: string; sessions: Set<string>; bestOneRm: number; lastWeight: number | null; latestReps: number; latestSets: number }
  >();

  for (const set of sets) {
    const key = set.exerciseTemplateId ?? set.exerciseTitle;
    const current = exerciseMap.get(key) ?? {
      title: set.exerciseTitle,
      sessions: new Set<string>(),
      bestOneRm: 0,
      lastWeight: null,
      latestReps: 0,
      latestSets: 0,
    };
    current.sessions.add(yyyyMmDd(set.performedAt));
    current.bestOneRm = Math.max(current.bestOneRm, set.estimatedOneRmKg ?? 0);
    if (!current.latestSets || current.sessions.has(yyyyMmDd(set.performedAt))) {
      current.lastWeight = set.weightKg;
      current.latestReps += set.reps ?? 0;
      current.latestSets += 1;
    }
    exerciseMap.set(key, current);
  }

  const topExercises = Array.from(exerciseMap.values())
    .sort((a, b) => b.sessions.size - a.sessions.size)
    .slice(0, 8);

  return (
    <AppFrame active="training">
      <PageHeader
        eyebrow="Training"
        title={nextSplit === "Rest" ? "Rest day" : `${nextSplit} targets`}
        description="Hevy history converted into practical next-session targets, volume signals, and progressive overload cues."
        variant="training"
      >
        <div className="command-metric">
          <span>This week</span>
          <strong>{Math.round(weeklyVolumeLb).toLocaleString()}</strong>
          <small>lb total volume</small>
        </div>
      </PageHeader>

      {params.notice ? <div className="toast success">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast">{params.error}</div> : null}

      <section className="content-grid">
        <Panel eyebrow="Next workout" title={nextSplit} className="training-panel" meta={
            <form action={generateRecommendationsAction}>
              <button className="ghost-button" type="submit">Recalculate</button>
            </form>
          }>
          <div className="target-list">
            {recommendations.map((rec) => (
              <article className="target-card" key={rec.id}>
                <div>
                  <strong>{rec.exerciseTitle}</strong>
                  <span>{rec.rationale}</span>
                </div>
                <div className="target-prescription">
                  <b>{rec.targetWeightKg ? formatLiftLb(rec.targetWeightKg) : "Bodyweight"}</b>
                  <small>{rec.targetSets} x {rec.targetRepsMin}-{rec.targetRepsMax}</small>
                </div>
              </article>
            ))}
            {!recommendations.length ? (
              <EmptyState title="No targets yet" detail="Run the Hevy backfill from Settings, then recalculate recommendations." />
            ) : null}
          </div>
        </Panel>

        <Panel eyebrow="Sync" title="Hevy connection">
          <div className="sync-actions vertical">
            <form action={runHevyIncrementalAction}><button type="submit">Sync latest workouts</button></form>
          </div>
          <div className="metric-stack">
            <span>Latest workout</span>
            <strong>{lastWorkout?.title ?? "No workouts synced"}</strong>
            <small>{lastWorkout ? yyyyMmDd(lastWorkout.startTime) : "Connect Hevy in Settings"}</small>
          </div>
        </Panel>

        <Panel eyebrow="Progress" title="Most trained lifts" className="wide" meta={<StatusPill>Last 90 days</StatusPill>}>
          <div className="exercise-list">
            {topExercises.map((exercise) => (
              <div className="exercise-row" key={exercise.title}>
                <div>
                  <strong>{exercise.title}</strong>
                  <span>{exercise.sessions.size} sessions / last: {exercise.latestSets} sets, {exercise.latestReps} reps</span>
                </div>
                <b>{exercise.bestOneRm ? `${formatLiftLb(exercise.bestOneRm)} e1RM` : formatLiftLb(exercise.lastWeight)}</b>
              </div>
            ))}
            {!topExercises.length ? <p className="muted">No Hevy set data yet.</p> : null}
          </div>
        </Panel>

        <Panel eyebrow="Sessions" title="Recent workouts" className="wide">
          <div className="session-grid">
            {workouts.map((workout) => (
              <article className="session-card" key={workout.id}>
                <span>{yyyyMmDd(workout.startTime)}</span>
                <strong>{workout.title}</strong>
                <b>{workout.endTime ? `${Math.round((+workout.endTime - +workout.startTime) / 60000)} min` : "--"}</b>
              </article>
            ))}
          </div>
        </Panel>
      </section>
    </AppFrame>
  );
}
