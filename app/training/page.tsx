import { AppFrame } from "@/app/components/app-frame";
import { TrainingCommandCenter } from "@/app/components/training-command-center";
import { CommandHeader } from "@/app/components/ui-primitives";
import { requireOnboardedUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, appTimeZone, displayDate, kgToLb, localDateKey, startOfUtcDay, yyyyMmDd } from "@/lib/dates";
import { nextTrainingSplitAfterWorkoutTitle, splitFromWorkoutTitle } from "@/lib/training-split";

function formatLiftLb(kg?: number | null) {
  return kg ? `${Math.round(kgToLb(kg) / 5) * 5} lb` : "--";
}

function durationMinutes(start: Date, end?: Date | null) {
  return end ? `${Math.round((+end - +start) / 60000)}m` : "--";
}

function rpeTone(rpe?: number | null): "secondary-text" | "tertiary-text" | "danger-text" {
  if (rpe == null || rpe < 8) return "secondary-text";
  if (rpe < 9) return "tertiary-text";
  return "danger-text";
}

function strategyFromRationale(rationale: string) {
  const lower = rationale.toLowerCase();
  if (lower.includes("increase")) return "Progress Load";
  if (lower.includes("reduce")) return "Reset Load";
  if (lower.includes("hold")) return "Hold & Build";
  return "Progression";
}

export default async function TrainingPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireOnboardedUser();
  const params = await searchParams;
  const today = startOfUtcDay(new Date());
  const trainingStart = addUtcDays(today, -89);
  const heatmapStart = addUtcDays(today, -97);

  const [workouts, sets, recommendations] = await Promise.all([
    prisma.hevyWorkout.findMany({ where: { userId: user.id, startTime: { gte: heatmapStart } }, orderBy: { startTime: "desc" }, take: 80 }),
    prisma.hevyExerciseSet.findMany({
      where: { userId: user.id, performedAt: { gte: trainingStart } },
      orderBy: [{ performedAt: "desc" }, { exerciseIndex: "asc" }, { setIndex: "asc" }],
      take: 1200,
    }),
    prisma.exerciseRecommendation.findMany({
      where: { userId: user.id, status: "active" },
      orderBy: { createdAt: "desc" },
      take: 80,
    }),
  ]);

  const latestWorkout = workouts[0];
  const nextSplit = nextTrainingSplitAfterWorkoutTitle(latestWorkout?.title);
  const weeklyVolumeLb = sets
    .filter((set) => set.performedAt >= addUtcDays(today, -6))
    .reduce((sum, set) => sum + kgToLb(set.volumeKg ?? 0), 0);

  const setsByWorkout = new Map<string, typeof sets>();
  for (const set of sets) {
    setsByWorkout.set(set.workoutId, [...(setsByWorkout.get(set.workoutId) ?? []), set]);
  }

  const matchingWorkout = workouts.find((workout) => splitFromWorkoutTitle(workout.title) === nextSplit);
  const matchingWorkoutSets = matchingWorkout ? setsByWorkout.get(matchingWorkout.id) ?? [] : [];
  const exerciseOrder = new Map<string, number>();
  for (const set of matchingWorkoutSets) {
    const key = set.exerciseTemplateId ?? set.exerciseTitle;
    exerciseOrder.set(key, Math.min(exerciseOrder.get(key) ?? Number.MAX_SAFE_INTEGER, set.exerciseIndex));
    exerciseOrder.set(set.exerciseTitle, Math.min(exerciseOrder.get(set.exerciseTitle) ?? Number.MAX_SAFE_INTEGER, set.exerciseIndex));
  }

  const sortedRecommendations = [...recommendations]
    .filter((rec) => rec.splitDay === nextSplit)
    .sort((a, b) => {
      const aOrder = exerciseOrder.get(a.exerciseTemplateId ?? a.exerciseTitle) ?? Number.MAX_SAFE_INTEGER;
      const bOrder = exerciseOrder.get(b.exerciseTemplateId ?? b.exerciseTitle) ?? Number.MAX_SAFE_INTEGER;
      return aOrder - bOrder || b.createdAt.getTime() - a.createdAt.getTime() || a.exerciseTitle.localeCompare(b.exerciseTitle);
    });
  const dedupedRecommendations = Array.from(
    sortedRecommendations.reduce((map, rec) => {
      const key = rec.exerciseTitle.toLowerCase().trim();
      if (!map.has(key)) map.set(key, rec);
      return map;
    }, new Map<string, (typeof sortedRecommendations)[number]>()),
  ).map(([, rec]) => rec);

  const targetRows = dedupedRecommendations.map((rec) => {
    const key = rec.exerciseTemplateId ?? rec.exerciseTitle;
    const matchingSets = sets.filter((set) => (set.exerciseTemplateId ?? set.exerciseTitle) === key || set.exerciseTitle === rec.exerciseTitle);
    const latestWorkoutId = matchingSets[0]?.workoutId;
    const latestSets = latestWorkoutId
      ? matchingSets.filter((set) => set.workoutId === latestWorkoutId).sort((a, b) => a.setIndex - b.setIndex)
      : [];
    const bestOneRmKg = matchingSets.reduce((best, set) => Math.max(best, set.estimatedOneRmKg ?? 0), 0);

    return {
      id: rec.id,
      key,
      exerciseTitle: rec.exerciseTitle,
      targetWeight: rec.targetWeightKg ? formatLiftLb(rec.targetWeightKg) : "Bodyweight",
      targetPrescription: `${rec.targetSets} x ${rec.targetRepsMin}-${rec.targetRepsMax}`,
      rationale: rec.rationale,
      bestOneRm: bestOneRmKg ? `${formatLiftLb(bestOneRmKg)} e1RM` : "--",
      lastSessionDate: latestSets[0] ? displayDate(latestSets[0].performedAt, { includeYear: true, timeZone: appTimeZone }) : "--",
      strategy: strategyFromRationale(rec.rationale),
      sets: latestSets.map((set) => ({
        id: set.id,
        setIndex: set.setIndex,
        weight: formatLiftLb(set.weightKg),
        reps: set.reps == null ? "--" : String(set.reps),
        rpe: set.rpe == null ? "--" : set.rpe.toFixed(1),
        rpeTone: rpeTone(set.rpe),
        volume: set.volumeKg ? `${Math.round(kgToLb(set.volumeKg)).toLocaleString()} lb` : "--",
      })),
    };
  });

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
    current.sessions.add(localDateKey(set.performedAt));
    current.bestOneRm = Math.max(current.bestOneRm, set.estimatedOneRmKg ?? 0);
    if (current.latestSets === 0 || localDateKey(set.performedAt) === localDateKey(sets[0]?.performedAt ?? set.performedAt)) {
      current.lastWeight = set.weightKg;
      current.latestReps += set.reps ?? 0;
      current.latestSets += 1;
    }
    exerciseMap.set(key, current);
  }

  const topExercises = Array.from(exerciseMap.values())
    .sort((a, b) => b.sessions.size - a.sessions.size)
    .slice(0, 8)
    .map((exercise) => ({
      title: exercise.title,
      sessions: exercise.sessions.size,
      latest: `${exercise.latestSets} sets, ${exercise.latestReps} reps`,
      best: exercise.bestOneRm ? `${formatLiftLb(exercise.bestOneRm)} e1RM` : formatLiftLb(exercise.lastWeight),
    }));

  const workoutLogs = workouts.slice(0, 8).map((workout) => {
    const workoutSets = setsByWorkout.get(workout.id) ?? [];
    const volume = workoutSets.reduce((sum, set) => sum + kgToLb(set.volumeKg ?? 0), 0);
    const exercises = new Set(workoutSets.map((set) => set.exerciseTemplateId ?? set.exerciseTitle));
    return {
      id: workout.id,
      title: workout.title,
      date: displayDate(workout.startTime, { includeYear: true, timeZone: appTimeZone }),
      duration: durationMinutes(workout.startTime, workout.endTime),
      volume: volume ? `${Math.round(volume).toLocaleString()} lb` : "--",
      exerciseCount: exercises.size,
    };
  });

  const workoutsByDate = new Map<string, { count: number; volume: number }>();
  for (const workout of workouts) {
    const date = localDateKey(workout.startTime);
    const volume = (setsByWorkout.get(workout.id) ?? []).reduce((sum, set) => sum + kgToLb(set.volumeKg ?? 0), 0);
    const current = workoutsByDate.get(date) ?? { count: 0, volume: 0 };
    current.count += 1;
    current.volume += volume;
    workoutsByDate.set(date, current);
  }
  const heatmapDays = Array.from({ length: 98 }, (_, index) => {
    const date = addUtcDays(heatmapStart, index);
    const key = yyyyMmDd(date);
    const day = workoutsByDate.get(key);
    return { date: key, count: day?.count ?? 0, volume: day?.volume ?? 0 };
  });

  return (
    <AppFrame active="training">
      <CommandHeader eyebrow="Training Command" title="Workout Intelligence">
        <div className="compact-stat">
          <span>Weekly Volume</span>
          <strong className="primary-text">{Math.round(weeklyVolumeLb).toLocaleString()} lb</strong>
        </div>
      </CommandHeader>

      {params.notice ? <div className="toast success" role="status" aria-live="polite">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast" role="alert">{params.error}</div> : null}

      <TrainingCommandCenter
        nextSplit={nextSplit}
        targetRows={targetRows}
        workoutLogs={workoutLogs}
        heatmapDays={heatmapDays}
        topExercises={topExercises}
        lastMatchingWorkout={matchingWorkout ? displayDate(matchingWorkout.startTime, { includeYear: true, timeZone: appTimeZone }) : undefined}
      />
    </AppFrame>
  );
}
