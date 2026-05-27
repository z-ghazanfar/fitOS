import { AppFrame } from "@/app/components/app-frame";
import { CommandHeader, EmptyState, Panel, SectionHeader, StatusPill } from "@/app/components/ui-primitives";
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

function durationMinutes(start: Date, end?: Date | null) {
  return end ? `${Math.round((+end - +start) / 60000)}m` : "--";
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
      orderBy: [{ performedAt: "desc" }, { exerciseIndex: "asc" }, { setIndex: "asc" }],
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
    if (current.latestSets === 0 || yyyyMmDd(set.performedAt) === yyyyMmDd(sets[0]?.performedAt ?? set.performedAt)) {
      current.lastWeight = set.weightKg;
      current.latestReps += set.reps ?? 0;
      current.latestSets += 1;
    }
    exerciseMap.set(key, current);
  }

  const topExercises = Array.from(exerciseMap.values())
    .sort((a, b) => b.sessions.size - a.sessions.size)
    .slice(0, 8);
  const selectedTitle = recommendations[0]?.exerciseTitle ?? topExercises[0]?.title;
  const selectedSets = selectedTitle ? sets.filter((set) => set.exerciseTitle === selectedTitle) : [];
  const selectedWorkoutId = selectedSets[0]?.workoutId;
  const selectedWorkoutSets = selectedWorkoutId
    ? selectedSets.filter((set) => set.workoutId === selectedWorkoutId).sort((a, b) => a.setIndex - b.setIndex)
    : [];
  const selectedBest = selectedSets.reduce((best, set) => Math.max(best, set.estimatedOneRmKg ?? 0), 0);

  return (
    <AppFrame active="training">
      <CommandHeader eyebrow="Training Command" title="Workout Intelligence">
        <div className="compact-stat">
          <span>Weekly Volume</span>
          <strong className="primary-text">{Math.round(weeklyVolumeLb).toLocaleString()} lb</strong>
        </div>
        <form action={runHevyIncrementalAction}>
          <button type="submit">
            <span className="material-symbols-outlined" aria-hidden="true">sync</span>
            Sync Hevy Data
          </button>
        </form>
      </CommandHeader>

      {params.notice ? <div className="toast success" role="status" aria-live="polite">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast" role="alert">{params.error}</div> : null}

      <section className="content-grid">
        <Panel
          className="span-8"
          title="Target Progressive Overload"
          meta={<StatusPill tone="good">Next Session</StatusPill>}
        >
          {recommendations.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Exercise</th>
                    <th>Target Weight</th>
                    <th>Sets/Reps</th>
                    <th>Rationale</th>
                  </tr>
                </thead>
                <tbody>
                  {recommendations.slice(0, 7).map((rec) => (
                    <tr key={rec.id}>
                      <td className="primary-text">{rec.exerciseTitle}</td>
                      <td>{rec.targetWeightKg ? formatLiftLb(rec.targetWeightKg) : "Bodyweight"}</td>
                      <td>
                        {rec.targetSets} x {rec.targetRepsMin}-{rec.targetRepsMax}
                      </td>
                      <td className="muted">{rec.rationale}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No targets yet" detail="Run the Hevy backfill from Settings, then recalculate recommendations." />
          )}
          <div className="sync-actions">
            <form action={generateRecommendationsAction}>
              <button className="ghost-button" type="submit">Recalculate Targets</button>
            </form>
          </div>
        </Panel>

        <Panel className="span-4" title={`Next Session: ${nextSplit}`} meta={<span className="material-symbols-outlined primary-text">trending_up</span>}>
          <div className="target-list">
            {recommendations.slice(0, 3).map((rec) => (
              <article className="target-card" key={rec.id}>
                <div>
                  <strong>{rec.exerciseTitle}</strong>
                  <span>{rec.targetWeightKg ? "Load progression" : "Execution target"}</span>
                </div>
                <div className="target-prescription">
                  <b>{rec.targetWeightKg ? formatLiftLb(rec.targetWeightKg) : "BW"}</b>
                  <small>{rec.targetSets} x {rec.targetRepsMin}-{rec.targetRepsMax}</small>
                </div>
              </article>
            ))}
            {!recommendations.length ? <p className="muted">No active strategy yet.</p> : null}
          </div>
        </Panel>

        <Panel className="span-5" title="Hevy Session Logs" meta={<StatusPill>{workouts.length} recent</StatusPill>}>
          <div className="session-list">
            {workouts.slice(0, 5).map((workout) => (
              <article className="session-card" key={workout.id}>
                <div>
                  <strong>{workout.title}</strong>
                  <span>{yyyyMmDd(workout.startTime)}</span>
                </div>
                <div className="macro-strip">
                  <span>{durationMinutes(workout.startTime, workout.endTime)}</span>
                  <span>{workout.routineId ? "Routine synced" : "Manual session"}</span>
                </div>
              </article>
            ))}
            {!workouts.length ? <p className="muted">No workouts synced yet.</p> : null}
          </div>
        </Panel>

        <Panel
          className="span-7"
          title="Exercise Analytics"
          meta={<StatusPill tone="good">Est 1RM: {selectedBest ? formatLiftLb(selectedBest) : "--"}</StatusPill>}
        >
          <SectionHeader eyebrow="Current Selection" title={selectedTitle ?? "No exercise selected"} icon="analytics" />
          {selectedWorkoutSets.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Set</th>
                    <th>Weight</th>
                    <th>Reps</th>
                    <th>RPE</th>
                    <th>Volume</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedWorkoutSets.map((set) => (
                    <tr key={set.id}>
                      <td>{String(set.setIndex + 1).padStart(2, "0")}</td>
                      <td>{formatLiftLb(set.weightKg)}</td>
                      <td>{set.reps ?? "--"}</td>
                      <td className={set.rpe && set.rpe >= 9 ? "danger-text" : set.rpe && set.rpe >= 8 ? "tertiary-text" : "secondary-text"}>
                        {set.rpe?.toFixed(1) ?? "--"}
                      </td>
                      <td>{set.volumeKg ? `${Math.round(kgToLb(set.volumeKg)).toLocaleString()} lb` : "--"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="Exercise detail unavailable" detail="Sync Hevy sets to populate recent set-level analytics." />
          )}
          <p className="muted">Last recorded session: {selectedWorkoutSets[0] ? yyyyMmDd(selectedWorkoutSets[0].performedAt) : "--"}</p>
        </Panel>

        <Panel className="wide" title="Most Trained Lifts" meta={<StatusPill>Last 90 days</StatusPill>}>
          <div className="exercise-list">
            {topExercises.map((exercise) => (
              <div className="exercise-row" key={exercise.title}>
                <div>
                  <strong>{exercise.title}</strong>
                  <span>{exercise.sessions.size} sessions / latest: {exercise.latestSets} sets, {exercise.latestReps} reps</span>
                </div>
                <b>{exercise.bestOneRm ? `${formatLiftLb(exercise.bestOneRm)} e1RM` : formatLiftLb(exercise.lastWeight)}</b>
              </div>
            ))}
            {!topExercises.length ? <p className="muted">No Hevy set data yet.</p> : null}
          </div>
        </Panel>
      </section>
    </AppFrame>
  );
}
