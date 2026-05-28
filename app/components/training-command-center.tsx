"use client";

import { useMemo, useState } from "react";
import { generateRecommendationsAction } from "@/app/actions";
import { EmptyState, Panel, SectionHeader, StatusPill } from "@/app/components/ui-primitives";

type SetRow = {
  id: string;
  setIndex: number;
  weight: string;
  reps: string;
  rpe: string;
  rpeTone: "secondary-text" | "tertiary-text" | "danger-text";
  volume: string;
};

type TargetRow = {
  id: string;
  key: string;
  exerciseTitle: string;
  targetWeight: string;
  targetPrescription: string;
  rationale: string;
  bestOneRm: string;
  lastSessionDate: string;
  strategy: string;
  sets: SetRow[];
};

type WorkoutLog = {
  id: string;
  title: string;
  date: string;
  duration: string;
  volume: string;
  exerciseCount: number;
};

type HeatmapDay = {
  date: string;
  count: number;
  volume: number;
};

type TopExercise = {
  title: string;
  sessions: number;
  latest: string;
  best: string;
};

function heatLevel(day: HeatmapDay) {
  if (day.count === 0) return 0;
  if (day.volume >= 25000 || day.count >= 2) return 4;
  if (day.volume >= 16000) return 3;
  if (day.volume >= 8000) return 2;
  return 1;
}

function WorkoutHeatmap({ days }: { days: HeatmapDay[] }) {
  const trainedDays = days.filter((day) => day.count > 0).length;
  const totalVolume = days.reduce((sum, day) => sum + day.volume, 0);

  return (
    <div className="heatmap-wrap">
      <div className="heatmap-summary">
        <div>
          <span>Training Days</span>
          <strong>{trainedDays}</strong>
        </div>
        <div>
          <span>Volume</span>
          <strong>{Math.round(totalVolume).toLocaleString()} lb</strong>
        </div>
      </div>
      <div className="workout-heatmap" role="img" aria-label={`${trainedDays} workout days in the displayed range`}>
        {days.map((day) => (
          <span
            className={`heatmap-cell level-${heatLevel(day)}`}
            key={day.date}
            title={`${day.date}: ${day.count} workout${day.count === 1 ? "" : "s"}, ${Math.round(day.volume).toLocaleString()} lb`}
          />
        ))}
      </div>
      <div className="heatmap-legend" aria-hidden="true">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <i className={`heatmap-cell level-${level}`} key={level} />
        ))}
        <span>More</span>
      </div>
    </div>
  );
}

export function TrainingCommandCenter({
  nextSplit,
  targetRows,
  workoutLogs,
  heatmapDays,
  topExercises,
  lastMatchingWorkout,
}: {
  nextSplit: string;
  targetRows: TargetRow[];
  workoutLogs: WorkoutLog[];
  heatmapDays: HeatmapDay[];
  topExercises: TopExercise[];
  lastMatchingWorkout?: string;
}) {
  const [selectedKey, setSelectedKey] = useState(targetRows[0]?.key ?? topExercises[0]?.title ?? "");
  const selectedTarget = useMemo(
    () => targetRows.find((target) => target.key === selectedKey) ?? targetRows[0],
    [selectedKey, targetRows],
  );

  return (
    <section className="content-grid">
      <Panel
        className="span-8"
        title="Target Progressive Overload"
        meta={<StatusPill tone="good">{targetRows.length} ordered targets</StatusPill>}
      >
        <SectionHeader eyebrow="Next workout" title={nextSplit} />
        {targetRows.length ? (
          <div className="table-scroll">
            <table className="data-table target-table">
              <thead>
                <tr>
                  <th>Exercise</th>
                  <th>Target Weight</th>
                  <th>Sets/Reps</th>
                  <th>Strategy</th>
                  <th>Rationale</th>
                </tr>
              </thead>
              <tbody>
                {targetRows.map((target) => (
                  <tr className={selectedTarget?.key === target.key ? "selected-row" : ""} key={target.id}>
                    <td>
                      <button className="table-select-button" type="button" onClick={() => setSelectedKey(target.key)}>
                        {target.exerciseTitle}
                      </button>
                    </td>
                    <td>{target.targetWeight}</td>
                    <td>{target.targetPrescription}</td>
                    <td className="secondary-text">{target.strategy}</td>
                    <td className="muted">{target.rationale}</td>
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

      <Panel className="span-4" title="Next Session Brief" meta={<StatusPill tone="blue">{nextSplit}</StatusPill>}>
        <div className="brief-stack">
          <div className="compact-stat">
            <span>Session</span>
            <strong>{nextSplit}</strong>
          </div>
          <div className="compact-row">
            <span>Ordered Targets</span>
            <b>{targetRows.length}</b>
          </div>
          <div className="compact-row">
            <span>Last Matching Workout</span>
            <b>{lastMatchingWorkout ?? "--"}</b>
          </div>
          <div className="quote-callout">
            {selectedTarget
              ? `${selectedTarget.exerciseTitle}: ${selectedTarget.targetWeight}, ${selectedTarget.targetPrescription}.`
              : "Targets will appear after the next recommendation run."}
          </div>
        </div>
      </Panel>

      <Panel className="span-5" title="Training Consistency" meta={<StatusPill>14 weeks</StatusPill>}>
        <WorkoutHeatmap days={heatmapDays} />
      </Panel>

      <Panel
        className="span-7"
        title="Exercise Analytics"
        meta={<StatusPill tone="good">Est 1RM: {selectedTarget?.bestOneRm ?? "--"}</StatusPill>}
      >
        <SectionHeader eyebrow="Selected Exercise" title={selectedTarget?.exerciseTitle ?? "No exercise selected"} icon="analytics" />
        {selectedTarget?.sets.length ? (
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
                {selectedTarget.sets.map((set) => (
                  <tr key={set.id}>
                    <td>{String(set.setIndex + 1).padStart(2, "0")}</td>
                    <td>{set.weight}</td>
                    <td>{set.reps}</td>
                    <td className={set.rpeTone}>{set.rpe}</td>
                    <td>{set.volume}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="Exercise detail unavailable" detail="Sync Hevy sets to populate recent set-level analytics." />
        )}
        <p className="muted">Last recorded session: {selectedTarget?.lastSessionDate ?? "--"}</p>
      </Panel>

      <Panel className="span-5" title="Hevy Session Logs" meta={<StatusPill>{workoutLogs.length} recent</StatusPill>}>
        <div className="session-list">
          {workoutLogs.slice(0, 5).map((workout) => (
            <article className="session-card" key={workout.id}>
              <div>
                <strong>{workout.title}</strong>
                <span>{workout.date}</span>
              </div>
              <div className="macro-strip">
                <span>{workout.duration}</span>
                <span>{workout.volume}</span>
                <span>{workout.exerciseCount} exercises</span>
              </div>
            </article>
          ))}
          {!workoutLogs.length ? <p className="muted">No workouts synced yet.</p> : null}
        </div>
      </Panel>

      <Panel className="span-7" title="Most Trained Lifts" meta={<StatusPill>Last 90 days</StatusPill>}>
        <div className="exercise-list">
          {topExercises.map((exercise) => (
            <div className="exercise-row" key={exercise.title}>
              <div>
                <strong>{exercise.title}</strong>
                <span>{exercise.sessions} sessions / latest: {exercise.latest}</span>
              </div>
              <b>{exercise.best}</b>
            </div>
          ))}
          {!topExercises.length ? <p className="muted">No Hevy set data yet.</p> : null}
        </div>
      </Panel>
    </section>
  );
}
