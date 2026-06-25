import { AppFrame } from "@/app/components/app-frame";
import { TrainingExperience } from "@/app/components/training-experience";
import { requireOnboardedUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, appTimeZone, displayDate, kgToLb, localDateKey, startOfUtcDay } from "@/lib/dates";
import { nextTrainingSplitAfterWorkoutTitle, splitFromWorkoutTitle, weeklySplit } from "@/lib/training-split";
import {
  buildAdaptiveMuscleTargets,
  computeMuscleCapacity,
  experienceFromPhase,
  projectMuscleVolumes,
  summarizeMuscleVolumes,
  volumeGoalFromCoachGoal,
} from "@/lib/training-muscle-model";
import { getOrCreateCoachProfile } from "@/lib/ai/coach-profile";
import { getOrderedRoutines, resolveNextRoutine, routineMatchesWorkoutTitle, type SetPrescription } from "@/lib/routines";
import { movementKey } from "@/lib/movement";
import { resolveExerciseMedia } from "@/lib/exercisedb";

function formatLiftLb(kg?: number | null) {
  return kg ? `${Math.round(kgToLb(kg) / 5) * 5} lb` : "--";
}

function durationMin(start: Date, end?: Date | null) {
  return end ? Math.max(1, Math.round((+end - +start) / 60000)) : null;
}

function rpeTone(rpe?: number | null): "secondary-text" | "tertiary-text" | "danger-text" {
  if (rpe == null || rpe < 8) return "secondary-text";
  if (rpe < 9) return "tertiary-text";
  return "danger-text";
}

function strategyFromRationale(rationale: string) {
  const lower = rationale.toLowerCase();
  if (lower.includes("deload") || lower.includes("reduce")) return "Reset & rebuild";
  if (lower.includes("add") || lower.includes("jump")) return "Progress load";
  if (lower.includes("hold") || lower.includes("drive")) return "Hold & build";
  return "Progression";
}

function repLabel(low: number, high: number) {
  return low === high ? `${low}` : `${low}-${high}`;
}

type SetPlanRow = { kind: SetPrescription["kind"]; weight: string; reps: string; rpe: string };

function formatSetPlan(plan: SetPrescription[]): SetPlanRow[] {
  return plan.map((set) => ({
    kind: set.kind,
    weight: set.weightKg ? formatLiftLb(set.weightKg) : "Bodyweight",
    reps: repLabel(set.repLow, set.repHigh),
    rpe: set.rpe == null ? "--" : `RPE ${set.rpe % 1 === 0 ? set.rpe.toFixed(0) : set.rpe.toFixed(1)}`,
  }));
}

// Condense the per-set plan into a one-line label, e.g. "2×8 @ 70 lb + 1×12 @ 60 lb".
function planLabel(rows: SetPlanRow[]): string {
  if (!rows.length) return "";
  const groups: Array<{ count: number; reps: string; weight: string }> = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.reps === row.reps && last.weight === row.weight) last.count += 1;
    else groups.push({ count: 1, reps: row.reps, weight: row.weight });
  }
  return groups
    .map((group) => `${group.count}×${group.reps}${group.weight && group.weight !== "Bodyweight" ? ` @ ${group.weight}` : ""}`)
    .join(" + ");
}

function equipmentFromTitle(title: string) {
  const lower = title.toLowerCase();
  if (lower.includes("barbell")) return "Barbell";
  if (lower.includes("dumbbell")) return "Dumbbell";
  if (lower.includes("cable")) return "Cable";
  if (lower.includes("machine") || lower.includes("lever") || lower.includes("smith")) return "Machine";
  if (lower.includes("bodyweight") || lower.includes("push-up") || lower.includes("pull-up") || lower.includes("chin-up")) return "Bodyweight";
  return "Loaded";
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
  const last7Start = addUtcDays(today, -6);
  const prevWeekStart = addUtcDays(today, -13);

  const [workouts, sets, recommendations, coachProfile, routines] = await Promise.all([
    prisma.hevyWorkout.findMany({ where: { userId: user.id, startTime: { gte: trainingStart } }, orderBy: { startTime: "desc" }, take: 80 }),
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
    getOrCreateCoachProfile(user.id),
    getOrderedRoutines(user.id),
  ]);

  // Adaptive volume targets: scale the literature landmarks by the lifter's goal
  // and experience, then calibrate the ceiling to the volume they actually recover
  // from in their own logs — instead of one flat target for everyone.
  const muscleCapacity = computeMuscleCapacity(sets.map((set) => ({ exerciseTitle: set.exerciseTitle, setType: set.setType, reps: set.reps, weightKg: set.weightKg, performedAt: set.performedAt })));
  const adaptiveTargets = buildAdaptiveMuscleTargets({
    goal: volumeGoalFromCoachGoal(coachProfile.primaryGoal),
    experience: experienceFromPhase(coachProfile.currentPhase),
    capacity: muscleCapacity,
  });

  const latestWorkout = workouts[0];
  const nextRoutine = resolveNextRoutine(
    routines,
    workouts.map((workout) => ({ title: workout.title, routineId: workout.routineId, startTime: workout.startTime })),
  );
  const usingRoutines = routines.length > 0 && nextRoutine != null;
  const nextSplit = usingRoutines ? nextRoutine!.title : nextTrainingSplitAfterWorkoutTitle(latestWorkout?.title);

  // Does a given logged set belong to the upcoming routine's sessions? Matches by
  // Hevy routine id, falling back to the workout title (legacy / manual logs).
  const inNextRoutineSession = (set: { routineId: string | null; workoutTitle: string }) =>
    usingRoutines
      ? (set.routineId != null && set.routineId === nextRoutine!.externalId) || routineMatchesWorkoutTitle(nextRoutine!, set.workoutTitle)
      : splitFromWorkoutTitle(set.workoutTitle) === nextSplit;
  const weeklyVolumeLb = sets
    .filter((set) => set.performedAt >= last7Start)
    .reduce((sum, set) => sum + kgToLb(set.volumeKg ?? 0), 0);
  const workingSetsLast7 = sets.filter((set) => set.performedAt >= last7Start);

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

  const targetRows = dedupedRecommendations
    .filter((rec) => rec.exerciseTitle !== "Rest day")
    .map((rec) => {
      const recMovement = rec.movementKey ?? movementKey(rec.exerciseTitle);
      // Match by movement pattern so a substituted variant (e.g. machine vs
      // plate-loaded leg press) still counts toward the same slot.
      const matchingSets = sets.filter((set) => movementKey(set.exerciseTitle) === recMovement);

      // Only compare within the same routine's sessions. Shoulder press fresh on
      // Push 2 is not comparable to a fatigued Push 1, so "vs last time" and the
      // shown last session are scoped to this routine.
      const sameSplitSets = matchingSets.filter((set) => inNextRoutineSession(set));
      const compareSets = sameSplitSets.length ? sameSplitSets : matchingSets;

      const byDay = new Map<string, typeof compareSets>();
      for (const set of compareSets) {
        const dayKey = localDateKey(set.performedAt);
        byDay.set(dayKey, [...(byDay.get(dayKey) ?? []), set]);
      }
      const dayKeys = Array.from(byDay.keys()).sort((a, b) => (a < b ? 1 : -1));
      const latestSets = (byDay.get(dayKeys[0]) ?? []).slice().sort((a, b) => a.setIndex - b.setIndex);
      const prevSets = byDay.get(dayKeys[1]) ?? [];

      const bestOneRmKg = matchingSets.reduce((best, set) => Math.max(best, set.estimatedOneRmKg ?? 0), 0);

      const topSet = (group: typeof matchingSets) =>
        group.reduce<{ weightKg: number; reps: number } | null>((best, set) => {
          const weightKg = set.weightKg ?? 0;
          if (!best || weightKg > best.weightKg) return { weightKg, reps: set.reps ?? 0 };
          return best;
        }, null);
      const latestTop = topSet(latestSets);
      const prevTop = topSet(prevSets);

      let progressNote = "First tracked session — set the baseline.";
      let progressTone: "up" | "flat" | "down" = "flat";
      if (latestTop && prevTop) {
        const dLb = Math.round(kgToLb(latestTop.weightKg - prevTop.weightKg));
        if (dLb >= 1) {
          progressNote = `+${dLb} lb since last time`;
          progressTone = "up";
        } else if (dLb <= -1) {
          progressNote = `${dLb} lb vs last time`;
          progressTone = "down";
        } else if (latestTop.reps > prevTop.reps) {
          progressNote = `+${latestTop.reps - prevTop.reps} rep${latestTop.reps - prevTop.reps > 1 ? "s" : ""} since last time`;
          progressTone = "up";
        } else if (latestTop.reps < prevTop.reps) {
          progressNote = `${latestTop.reps - prevTop.reps} reps vs last time`;
          progressTone = "down";
        } else {
          progressNote = "Matched last session — time to push";
          progressTone = "flat";
        }
      }

      const prByDay = new Map<string, number>();
      for (const set of matchingSets) {
        const dayKey = localDateKey(set.performedAt);
        prByDay.set(dayKey, Math.max(prByDay.get(dayKey) ?? 0, set.estimatedOneRmKg ?? 0));
      }
      const prHistory = Array.from(prByDay.entries())
        .filter(([, value]) => value > 0)
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
        .slice(-8)
        .map(([day, value]) => ({
          label: displayDate(day, { timeZone: appTimeZone }),
          oneRmLb: Math.round(kgToLb(value) / 5) * 5,
        }));

      const media = resolveExerciseMedia(rec.exerciseTitle);

      const setPlan = Array.isArray(rec.setPlan) ? formatSetPlan(rec.setPlan as unknown as SetPrescription[]) : [];
      const hasVariedPlan = setPlan.length > 0 && new Set(setPlan.map((row) => `${row.reps}|${row.weight}`)).size > 1;

      // Surface a one-off substitution: the slot's planned exercise vs what was
      // actually logged last time (e.g. machine swapped for plate-loaded).
      const lastLoggedTitle = latestSets[0]?.exerciseTitle;
      const substitutionNote =
        lastLoggedTitle && lastLoggedTitle.toLowerCase().trim() !== rec.exerciseTitle.toLowerCase().trim()
          ? `Last logged as ${lastLoggedTitle}`
          : null;

      return {
        id: rec.id,
        exerciseTitle: rec.exerciseTitle,
        equipment: equipmentFromTitle(rec.exerciseTitle),
        media: media.url,
        isGif: media.isGif,
        target: media.target,
        secondary: media.secondary,
        instructions: media.instructions,
        prHistory,
        targetSets: rec.targetSets,
        targetRepsMin: rec.targetRepsMin,
        targetRepsMax: rec.targetRepsMax,
        targetWeight: rec.targetWeightKg ? formatLiftLb(rec.targetWeightKg) : "Bodyweight",
        targetPrescription: setPlan.length ? planLabel(setPlan) : `${rec.targetSets} × ${rec.targetRepsMin}-${rec.targetRepsMax}`,
        setPlan,
        hasVariedPlan,
        substitutionNote,
        rationale: rec.rationale,
        bestOneRm: bestOneRmKg ? formatLiftLb(bestOneRmKg) : "--",
        strategy: strategyFromRationale(rec.rationale),
        progressNote,
        progressTone,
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

  const muscleRows = summarizeMuscleVolumes(workingSetsLast7, adaptiveTargets);
  const projectedMuscleRows = projectMuscleVolumes(
    muscleRows,
    targetRows.map((target) => ({ exerciseTitle: target.exerciseTitle, targetSets: target.targetSets })),
    adaptiveTargets,
  );

  const workoutBySplit = new Map<string, typeof workouts[number]>();
  for (const workout of workouts) {
    const split = splitFromWorkoutTitle(workout.title);
    if (split && !workoutBySplit.has(split)) workoutBySplit.set(split, workout);
  }

  const routineProgramDays = routines.map((routine, index) => {
    const workout = workouts.find(
      (item) => (item.routineId && item.routineId === routine.externalId) || routineMatchesWorkoutTitle(routine, item.title),
    );
    const isNext = nextRoutine?.id === routine.id;
    const dayExercises =
      isNext && targetRows.length
        ? targetRows.map((target) => ({
            id: target.id,
            title: target.exerciseTitle,
            media: target.media,
            isGif: target.isGif,
            prescription: target.targetPrescription,
          }))
        : routine.exercises.map((exercise) => {
            const media = resolveExerciseMedia(exercise.exerciseTitle);
            return {
              id: exercise.id,
              title: exercise.exerciseTitle,
              media: media.url,
              isGif: media.isGif,
              prescription: `${exercise.setCount || 3} × ${repLabel(exercise.repLow ?? 8, exercise.repHigh ?? 12)}`,
            };
          });

    return {
      id: routine.id,
      dayLabel: `Day ${index + 1}`,
      splitName: routine.title,
      isRest: false,
      isNext: Boolean(isNext),
      lastTrained: workout ? displayDate(workout.startTime, { includeYear: true, timeZone: appTimeZone }) : null,
      exercises: dayExercises,
    };
  });

  const legacyProgramDays = weeklySplit.map((split, index) => {
    const workout = workoutBySplit.get(split.name);
    const workoutSets = workout ? setsByWorkout.get(workout.id) ?? [] : [];
    const exercises = new Map<string, typeof workoutSets>();
    for (const set of workoutSets) {
      const exKey = `${set.exerciseIndex}:${set.exerciseTemplateId ?? set.exerciseTitle}`;
      exercises.set(exKey, [...(exercises.get(exKey) ?? []), set]);
    }
    const dayExercises =
      split.name === nextSplit && targetRows.length
        ? targetRows.map((target) => ({
            id: target.id,
            title: target.exerciseTitle,
            media: target.media,
            isGif: target.isGif,
            prescription: `${target.targetSets} × ${target.targetRepsMin}-${target.targetRepsMax}`,
          }))
        : Array.from(exercises.values())
            .sort((a, b) => (a[0]?.exerciseIndex ?? 0) - (b[0]?.exerciseIndex ?? 0))
            .slice(0, 6)
            .map((exerciseSets) => {
              const title = exerciseSets[0]?.exerciseTitle ?? "Untitled exercise";
              const media = resolveExerciseMedia(title);
              const avgReps = Math.round(exerciseSets.reduce((sum, set) => sum + (set.reps ?? 0), 0) / Math.max(exerciseSets.length, 1));
              return {
                id: exerciseSets[0]?.id ?? `${split.name}-${title}`,
                title,
                media: media.url,
                isGif: media.isGif,
                prescription: `${exerciseSets.length} × ${avgReps || "--"}`,
              };
            });

    return {
      id: split.name,
      dayLabel: `Day ${index + 1}`,
      splitName: split.name,
      isRest: split.name === "Rest",
      isNext: split.name === nextSplit,
      lastTrained: workout ? displayDate(workout.startTime, { includeYear: true, timeZone: appTimeZone }) : null,
      exercises: dayExercises,
    };
  });

  const programDays = usingRoutines ? routineProgramDays : legacyProgramDays;

  const nextDay = programDays.find((day) => day.isNext);
  const nextDayExerciseCount = nextDay?.exercises.length ?? 0;
  const todayPlan = {
    splitName: nextSplit,
    exerciseCount: nextDayExerciseCount,
  };

  const weekStrip = Array.from({ length: 7 }).map((_, i) => {
    const date = addUtcDays(today, i - 6);
    const dayKey = localDateKey(date);
    const trained = workouts.some((workout) => localDateKey(workout.startTime) === dayKey);
    const isToday = i === 6;
    return {
      id: dayKey,
      index: Number(dayKey.slice(-2)),
      label: ["S", "M", "T", "W", "T", "F", "S"][date.getUTCDay()] ?? "",
      splitName: "",
      isRest: false,
      isNext: isToday,
      trained: trained && !isToday,
    };
  });

  const focusMuscles = projectedMuscleRows
    .filter((muscle) => muscle.zone === "focus" || muscle.zone === "max")
    .sort((a, b) => b.sets - a.sets)
    .slice(0, 4)
    .map((muscle) => muscle.name);

  const workoutLogs = workouts.slice(0, 8).map((workout) => {
    const workoutSets = setsByWorkout.get(workout.id) ?? [];
    const volume = workoutSets.reduce((sum, set) => sum + kgToLb(set.volumeKg ?? 0), 0);
    const exercises = new Set(workoutSets.map((set) => set.exerciseTemplateId ?? set.exerciseTitle));
    const mins = durationMin(workout.startTime, workout.endTime);
    return {
      id: workout.id,
      title: workout.title,
      date: displayDate(workout.startTime, { includeYear: true, timeZone: appTimeZone }),
      duration: mins ? `${mins}m` : "--",
      volume: volume ? `${Math.round(volume).toLocaleString()} lb` : "--",
      exerciseCount: exercises.size,
    };
  });

  // Program stat grid
  const workoutsThisWeek = workouts.filter((workout) => workout.startTime >= last7Start).length;
  const trainingDayTarget = usingRoutines ? routines.length : weeklySplit.filter((split) => split.name !== "Rest").length;
  const durations = workouts.map((workout) => durationMin(workout.startTime, workout.endTime)).filter((value): value is number => value != null);
  const avgDuration = durations.length ? Math.round(durations.slice(0, 6).reduce((sum, value) => sum + value, 0) / Math.min(durations.length, 6)) : 0;

  const bestByExerciseLast7 = new Map<string, number>();
  const bestByExercisePrior = new Map<string, number>();
  for (const set of sets) {
    const exKey = set.exerciseTemplateId ?? set.exerciseTitle;
    const oneRm = set.estimatedOneRmKg ?? 0;
    if (set.performedAt >= last7Start) {
      bestByExerciseLast7.set(exKey, Math.max(bestByExerciseLast7.get(exKey) ?? 0, oneRm));
    } else {
      bestByExercisePrior.set(exKey, Math.max(bestByExercisePrior.get(exKey) ?? 0, oneRm));
    }
  }
  let prsThisWeek = 0;
  for (const [exKey, best] of bestByExerciseLast7) {
    if (best > (bestByExercisePrior.get(exKey) ?? 0)) prsThisWeek += 1;
  }

  const prevWeekVolume = sets
    .filter((set) => set.performedAt >= prevWeekStart && set.performedAt < last7Start)
    .reduce((sum, set) => sum + kgToLb(set.volumeKg ?? 0), 0);
  const volumeDeltaPct = prevWeekVolume ? Math.round(((weeklyVolumeLb - prevWeekVolume) / prevWeekVolume) * 100) : 0;

  const programStats = {
    weeklyVolumeLb: Math.round(weeklyVolumeLb),
    volumeDeltaPct,
    workoutsThisWeek,
    trainingDayTarget,
    avgDuration,
    prsThisWeek,
  };

  return (
    <AppFrame active="training">
      {params.notice ? <div className="toast success" role="status" aria-live="polite">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast" role="alert">{params.error}</div> : null}

      <TrainingExperience
        nextSplit={nextSplit}
        todayPlan={todayPlan}
        weekStrip={weekStrip}
        focusMuscles={focusMuscles}
        targetRows={targetRows}
        muscleRows={muscleRows}
        projectedMuscleRows={projectedMuscleRows}
        programDays={programDays}
        workoutLogs={workoutLogs}
        programStats={programStats}
        lastMatchingWorkout={matchingWorkout ? displayDate(matchingWorkout.startTime, { includeYear: true, timeZone: appTimeZone }) : undefined}
      />
    </AppFrame>
  );
}
