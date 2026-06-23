"use client";

import { useEffect, useMemo, useState } from "react";

import { generateRecommendationsAction } from "@/app/actions";
import { EmptyState, Panel, SectionHeader, StatusPill } from "@/app/components/ui-primitives";
import { displayDate } from "@/lib/dates";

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

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function WorkoutHeatmap({ days }: { days: HeatmapDay[] }) {
  const trainedDays = days.filter((day) => day.count > 0).length;
  const monthLabels = days.reduce<{ label: string; column: number }[]>((labels, day, index) => {
    const date = new Date(`${day.date}T00:00:00.000Z`);
    if (date.getUTCDate() !== 1 && index !== 0) return labels;
    const label = date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
    const column = Math.floor(index / 7) + 1;
    if (labels.at(-1)?.label !== label) labels.push({ label, column });
    return labels;
  }, []);

  return (
    <div className="heatmap-wrap">
      <div className="heatmap-summary">
        <div>
          <span>Training Days</span>
          <strong>{trainedDays}</strong>
        </div>
        <div>
          <span>Range</span>
          <strong>{days.length / 7} weeks</strong>
        </div>
      </div>
      <div className="heatmap-months" aria-hidden="true">
        {monthLabels.map((month) => (
          <span style={{ gridColumnStart: month.column }} key={`${month.label}-${month.column}`}>
            {month.label}
          </span>
        ))}
      </div>
      <div className="workout-heatmap" role="img" aria-label={`${trainedDays} workout days in the displayed range`}>
        {days.map((day) => (
          <span
            className={`heatmap-cell ${day.count > 0 ? "trained" : ""}`}
            key={day.date}
            title={`${displayDate(day.date, { includeYear: true })}: ${day.count} workout${day.count === 1 ? "" : "s"}${day.volume ? `, ${Math.round(day.volume).toLocaleString()} lb` : ""}`}
          />
        ))}
      </div>
      <div className="heatmap-legend" aria-hidden="true">
        <span>No workout</span>
        <i className="heatmap-cell" />
        <i className="heatmap-cell trained" />
        <span>Workout</span>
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
  const [selectedTargetId, setSelectedTargetId] = useState(targetRows[0]?.id ?? "");

  useEffect(() => {
    if (!targetRows.length) {
      setSelectedTargetId("");
      return;
    }

    if (!targetRows.some((target) => target.id === selectedTargetId)) {
      setSelectedTargetId(targetRows[0].id);
    }
  }, [selectedTargetId, targetRows]);

  const selectedTarget = useMemo(
    () => targetRows.find((target) => target.id === selectedTargetId) ?? targetRows[0],
    [selectedTargetId, targetRows],
  );

  return (
    <section className="content-grid">
      <div className="session-planning-grid">
        <Panel
          className="session-target-panel"
          title="Target Progressive Overload"
          meta={<StatusPill tone="good">{targetRows.length} targets</StatusPill>}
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
                    <tr
                      aria-selected={selectedTarget?.id === target.id}
                      className={cx("target-row", selectedTarget?.id === target.id && "selected")}
                      key={target.id}
                      onClick={() => setSelectedTargetId(target.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedTargetId(target.id);
                        }
                      }}
                      tabIndex={0}
                    >
                      <td>
                        <strong className="primary-text">{target.exerciseTitle}</strong>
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
            <EmptyState title="No targets yet" detail="Use the sidebar sync button, then recalculate recommendations." />
          )}
          <div className="sync-actions">
            <form action={generateRecommendationsAction}>
              <button className="ghost-button" type="submit">Recalculate Targets</button>
            </form>
          </div>
        </Panel>

        <div className="session-side-stack">
          <Panel className="session-brief-panel" title="Next Session Brief" meta={<StatusPill tone="blue">{nextSplit}</StatusPill>}>
            <div className="session-brief-grid">
              <div className="session-brief-stat">
                <span>Session</span>
                <strong>{nextSplit}</strong>
              </div>
              <div className="session-brief-stat">
                <span>Last trained</span>
                <strong>{lastMatchingWorkout ?? "--"}</strong>
              </div>
              <div className="session-brief-stat">
                <span>Exercise targets</span>
                <strong>{targetRows.length ? `${targetRows.length} active` : "Awaiting targets"}</strong>
              </div>
            </div>
            <p className="session-brief-note">
              Select a target exercise to inspect its latest sets, load, reps, and volume from the most recent Hevy sync.
            </p>
          </Panel>

          <Panel
            className="exercise-analytics-panel"
            title="Exercise Analytics"
            meta={<StatusPill tone="good">Est 1RM: {selectedTarget?.bestOneRm ?? "--"}</StatusPill>}
          >
            {targetRows.length ? (
              <div className="exercise-selector" role="listbox" aria-label="Select exercise for analytics">
                {targetRows.map((target) => (
                  <button
                    aria-selected={selectedTarget?.id === target.id}
                    className={cx("exercise-selector-option", selectedTarget?.id === target.id && "selected")}
                    key={target.id}
                    onClick={() => setSelectedTargetId(target.id)}
                    role="option"
                    type="button"
                  >
                    <strong>{target.exerciseTitle}</strong>
                    <span>{target.targetWeight} / {target.targetPrescription}</span>
                  </button>
                ))}
              </div>
            ) : null}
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
              <EmptyState title="Exercise detail unavailable" detail="Use the sidebar sync button to populate recent set-level analytics." />
            )}
            <p className="muted">Last recorded session: {selectedTarget?.lastSessionDate ?? "--"}</p>
          </Panel>
        </div>
      </div>

      <Panel className="span-5" title="Training Consistency" meta={<StatusPill>14 weeks</StatusPill>}>
        <WorkoutHeatmap days={heatmapDays} />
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
    </section>
  );
}
