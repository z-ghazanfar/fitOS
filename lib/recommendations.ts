import { prisma } from "@/lib/prisma";
import { kgToLb, lbToKg, localDateKey } from "@/lib/dates";
import { nextTrainingSplitAfterWorkoutTitle } from "@/lib/training-split";
import {
  buildSetPlan,
  getOrderedRoutines,
  resolveNextRoutine,
  routineMatchesWorkoutTitle,
  type Routine,
} from "@/lib/routines";
import { movementKey } from "@/lib/movement";

type Mechanic = "compound" | "isolation";

const COMPOUND_PATTERNS = /\b(squat|deadlift|bench|press|row|pulldown|pull[- ]?up|chin[- ]?up|lunge|dip|clean|snatch|thrust|hip thrust|good morning|rdl)\b/i;
const ISOLATION_PATTERNS = /\b(curl|extension|raise|fly|flye|pushdown|kickback|crunch|calf|shrug|pec deck|lateral|reverse fly|face pull|leg curl|leg extension)\b/i;

// Daily-undulating-style prescription keyed to movement complexity: compound lifts
// carry lower-rep strength work, isolation movements carry higher-rep pump work.
function classifyMechanic(title: string): Mechanic | null {
  if (ISOLATION_PATTERNS.test(title)) return "isolation";
  if (COMPOUND_PATTERNS.test(title)) return "compound";
  return null;
}

export function nextSplitDay(lastWorkoutTitle?: string | null) {
  return nextTrainingSplitAfterWorkoutTitle(lastWorkoutTitle);
}

function roundGymWeightLb(value: number) {
  return Math.round(value / 5) * 5;
}

function roundGymWeightKgFromLb(valueKg: number) {
  return lbToKg(roundGymWeightLb(kgToLb(valueKg)));
}

function displayLb(valueKg: number) {
  return `${roundGymWeightLb(kgToLb(valueKg))} lb`;
}

type RepRange = { min: number; max: number; sets: number; emphasis: string };

function prescriptionForMechanic(mechanic: Mechanic | null | undefined): RepRange {
  if (mechanic === "compound") return { min: 5, max: 8, sets: 4, emphasis: "strength" };
  if (mechanic === "isolation") return { min: 10, max: 15, sets: 3, emphasis: "pump" };
  return { min: 8, max: 12, sets: 3, emphasis: "hypertrophy" };
}

type SetLite = {
  performedAt: Date;
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
  estimatedOneRmKg: number | null;
};

// Shared progression decision: given recent exposures of a slot, decide the next
// top working weight and explain why (progress / hold / deload / rebuild).
function computeProgression(lastThree: SetLite[][], repLow: number, repHigh: number) {
  const latest = lastThree[0] ?? [];
  const workingSets = latest.filter((set) => set.weightKg && set.reps);
  if (!workingSets.length) {
    return { targetWeightKg: null as number | null, rationale: "", plateaued: false, hasData: false };
  }

  const avgReps = workingSets.reduce((sum, set) => sum + (set.reps ?? 0), 0) / workingSets.length;
  const maxWeight = Math.max(...workingSets.map((set) => set.weightKg ?? 0));
  const totalReps = workingSets.reduce((sum, set) => sum + (set.reps ?? 0), 0);
  const rpeSets = workingSets.filter((set) => set.rpe != null);
  const averageRpe = rpeSets.length ? rpeSets.reduce((sum, set) => sum + (set.rpe ?? 0), 0) / rpeSets.length : 0;

  const priorBest = Math.max(0, ...lastThree.flat().map((set) => set.estimatedOneRmKg ?? 0));
  const latestBest = Math.max(0, ...latest.map((set) => set.estimatedOneRmKg ?? 0));

  const priorMaxWeight = lastThree.length > 1 ? Math.max(0, ...lastThree[1].map((set) => set.weightKg ?? 0)) : 0;
  const priorTotalReps = lastThree.length > 1 ? lastThree[1].reduce((sum, set) => sum + (set.reps ?? 0), 0) : 0;
  const weightStalled = priorMaxWeight > 0 && maxWeight <= priorMaxWeight;
  const repsStalled = priorTotalReps > 0 && totalReps <= priorTotalReps;
  const plateaued = lastThree.length >= 3 && weightStalled && repsStalled;

  const hitTopRange = avgReps >= repHigh;
  const tooHard = averageRpe >= 9.5;
  const performanceDrop = priorBest > 0 && latestBest < priorBest * 0.96;

  let targetWeightKg = maxWeight;
  let rationale = `Hold ${displayLb(maxWeight)} on your heavy sets and drive total reps up toward ${repHigh}.`;

  if (plateaued) {
    targetWeightKg = roundGymWeightKgFromLb(maxWeight * 0.9);
    rationale = `Load and reps stalled across 3 sessions. Deload ~10% to ${displayLb(targetWeightKg)}, rebuild clean reps, then rotate to a fresh variation.`;
  } else if (hitTopRange && !tooHard && !performanceDrop) {
    targetWeightKg = roundGymWeightKgFromLb(maxWeight + lbToKg(5));
    rationale = `You averaged ${avgReps.toFixed(1)} reps near the top of the range, so add a small jump and reset toward ${repLow} reps on your heavy sets.`;
  } else if (performanceDrop || tooHard) {
    targetWeightKg = roundGymWeightKgFromLb(maxWeight * 0.95);
    rationale = performanceDrop
      ? "Estimated strength dipped (often a recovery signal), so reduce slightly and rebuild clean reps."
      : "Recent RPE was very high, so hold or reduce slightly before pushing load again.";
  }

  return { targetWeightKg, rationale, plateaued, hasData: true };
}

function groupExposures(sets: SetLite[]): SetLite[][] {
  const byDay = new Map<string, SetLite[]>();
  for (const set of sets) {
    const dayKey = localDateKey(set.performedAt);
    byDay.set(dayKey, [...(byDay.get(dayKey) ?? []), set]);
  }
  return Array.from(byDay.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([, value]) => value)
    .slice(0, 3);
}

export async function generateRecommendations(userId: string) {
  const routines = await getOrderedRoutines(userId);
  if (routines.length) {
    return generateRoutineRecommendations(userId, routines);
  }
  return generateRecommendationsLegacy(userId);
}

async function generateRoutineRecommendations(userId: string, routines: Routine[]) {
  const recentWorkouts = await prisma.hevyWorkout.findMany({
    where: { userId },
    orderBy: { startTime: "desc" },
    take: 40,
    select: { title: true, routineId: true, startTime: true },
  });

  const nextRoutine = resolveNextRoutine(routines, recentWorkouts);
  if (!nextRoutine) return generateRecommendationsLegacy(userId);
  const splitDay = nextRoutine.title;

  await prisma.exerciseRecommendation.updateMany({
    where: { userId, splitDay, status: "active" },
    data: { status: "superseded" },
  });

  // Pull working sets and keep only those logged in this routine's sessions, so a
  // substituted exercise still counts toward its slot and fatigue context matches.
  const candidateSets = await prisma.hevyExerciseSet.findMany({
    where: {
      userId,
      setType: { in: ["normal", "failure"] },
      weightKg: { not: null },
      reps: { not: null },
    },
    orderBy: { performedAt: "desc" },
    take: 600,
  });

  const routineSets = candidateSets.filter(
    (set) => (set.routineId && set.routineId === nextRoutine.externalId) || routineMatchesWorkoutTitle(nextRoutine, set.workoutTitle),
  );

  const byMovement = new Map<string, SetLite[]>();
  for (const set of routineSets) {
    const key = movementKey(set.exerciseTitle);
    byMovement.set(key, [...(byMovement.get(key) ?? []), { performedAt: set.performedAt, weightKg: set.weightKg, reps: set.reps, rpe: set.rpe, estimatedOneRmKg: set.estimatedOneRmKg }]);
  }

  let created = 0;
  for (const slot of nextRoutine.exercises) {
    const repLow = slot.repLow ?? 8;
    const repHigh = slot.repHigh ?? 12;
    const slotSets = byMovement.get(slot.movementKey) ?? [];
    const lastThree = groupExposures(slotSets);
    const progression = computeProgression(lastThree, repLow, repHigh);

    const plannedWeightKg = slot.sets.find((set) => set.type !== "warmup" && set.weightKg != null)?.weightKg ?? null;
    const topWeightKg = progression.hasData ? progression.targetWeightKg : plannedWeightKg;
    const setPlan = buildSetPlan(slot, topWeightKg);
    const rationale = progression.hasData
      ? progression.rationale
      : "First tracked session for this slot — hit your planned working sets and we'll calibrate from your numbers.";

    await prisma.exerciseRecommendation.create({
      data: {
        userId,
        splitDay,
        recommendationDate: new Date(),
        exerciseTemplateId: slot.exerciseTemplateId,
        exerciseTitle: slot.exerciseTitle,
        movementKey: slot.movementKey,
        routineExternalId: nextRoutine.externalId,
        slotIndex: slot.exerciseIndex,
        targetWeightKg: topWeightKg,
        targetSets: setPlan.length || slot.setCount || 3,
        targetRepsMin: repLow,
        targetRepsMax: repHigh,
        setPlan: setPlan as never,
        rationale,
      },
    });
    created += 1;
  }

  return { created, splitDay };
}

async function generateRecommendationsLegacy(userId: string) {
  const latestWorkout = await prisma.hevyWorkout.findFirst({
    where: { userId },
    orderBy: { startTime: "desc" },
  });
  const splitDay = nextTrainingSplitAfterWorkoutTitle(latestWorkout?.title);

  await prisma.exerciseRecommendation.updateMany({
    where: { userId, splitDay, status: "active" },
    data: { status: "superseded" },
  });

  if (splitDay === "Rest") {
    await prisma.exerciseRecommendation.create({
      data: {
        userId,
        splitDay,
        recommendationDate: new Date(),
        exerciseTitle: "Rest day",
        targetSets: 0,
        targetRepsMin: 0,
        targetRepsMax: 0,
        rationale: "Your split maps the next day as rest. Keep steps easy and prioritize sleep and calories.",
      },
    });
    return { created: 1, splitDay };
  }

  const recentSets = await prisma.hevyExerciseSet.findMany({
    where: {
      userId,
      workoutTitle: { contains: splitDay, mode: "insensitive" },
      setType: { in: ["normal", "failure"] },
      weightKg: { not: null },
      reps: { not: null },
    },
    orderBy: { performedAt: "desc" },
    take: 200,
  });

  const grouped = new Map<string, typeof recentSets>();
  for (const set of recentSets) {
    const key = set.exerciseTemplateId ?? set.exerciseTitle;
    grouped.set(key, [...(grouped.get(key) ?? []), set]);
  }

  let created = 0;
  for (const [, sets] of grouped) {
    const exposures = new Map<string, typeof sets>();
    for (const set of sets) {
      const dayKey = localDateKey(set.performedAt);
      exposures.set(dayKey, [...(exposures.get(dayKey) ?? []), set]);
    }

    const lastThree = Array.from(exposures.values()).slice(0, 3);
    const latest = lastThree[0] ?? [];
    if (!latest.length) {
      continue;
    }

    const exercise = latest[0];
    const mechanic = classifyMechanic(exercise.exerciseTitle);
    const prescription = prescriptionForMechanic(mechanic);

    const workingSets = latest.filter((set) => set.weightKg && set.reps);
    const avgReps =
      workingSets.reduce((sum, set) => sum + (set.reps ?? 0), 0) / Math.max(workingSets.length, 1);
    const maxWeight = Math.max(...workingSets.map((set) => set.weightKg ?? 0));
    const totalReps = workingSets.reduce((sum, set) => sum + (set.reps ?? 0), 0);
    const averageRpe =
      workingSets.filter((set) => set.rpe != null).reduce((sum, set) => sum + (set.rpe ?? 0), 0) /
      Math.max(workingSets.filter((set) => set.rpe != null).length, 1);

    const priorBest = Math.max(...lastThree.flat().map((set) => set.estimatedOneRmKg ?? 0));
    const latestBest = Math.max(...latest.map((set) => set.estimatedOneRmKg ?? 0));

    // Plateau detection (Push): a stall is when neither load nor total reps moved
    // across recent exposures even though effort is there.
    const priorMaxWeight = lastThree.length > 1 ? Math.max(...lastThree[1].map((set) => set.weightKg ?? 0)) : 0;
    const priorTotalReps = lastThree.length > 1 ? lastThree[1].reduce((sum, set) => sum + (set.reps ?? 0), 0) : 0;
    const weightStalled = priorMaxWeight > 0 && maxWeight <= priorMaxWeight;
    const repsStalled = priorTotalReps > 0 && totalReps <= priorTotalReps;
    const plateaued = lastThree.length >= 3 && weightStalled && repsStalled;

    const hitTopRange = avgReps >= prescription.max;
    const tooHard = averageRpe >= 9.5;
    const performanceDrop = priorBest > 0 && latestBest < priorBest * 0.96;

    let targetWeightKg = maxWeight;
    let rationale = `Hold ${displayLb(maxWeight)} and drive total reps up inside ${prescription.min}-${prescription.max} (${prescription.emphasis}).`;

    if (plateaued) {
      // Tried-and-tested overcoming sequence: push once, then switch if needed.
      targetWeightKg = roundGymWeightKgFromLb(maxWeight * 0.9);
      rationale = `Load and reps stalled across 3 sessions. Deload ~10% to ${displayLb(targetWeightKg)}, rebuild clean reps, then rotate to a fresh variation to keep the muscle growing.`;
    } else if (hitTopRange && !tooHard && !performanceDrop) {
      targetWeightKg = roundGymWeightKgFromLb(maxWeight + lbToKg(mechanic === "compound" ? 5 : 5));
      rationale = `You averaged ${avgReps.toFixed(1)} reps at the top of the ${prescription.min}-${prescription.max} range, so add one small jump and reset toward ${prescription.min} reps with strict form.`;
    } else if (performanceDrop || tooHard) {
      targetWeightKg = roundGymWeightKgFromLb(maxWeight * 0.95);
      rationale = performanceDrop
        ? "Recent estimated strength dipped (often a recovery or sleep signal), so reduce slightly and rebuild clean reps."
        : "Recent RPE was very high, so hold or reduce slightly before pushing load again.";
    }

    await prisma.exerciseRecommendation.create({
      data: {
        userId,
        splitDay,
        recommendationDate: new Date(),
        exerciseTemplateId: exercise.exerciseTemplateId,
        exerciseTitle: exercise.exerciseTitle,
        targetWeightKg,
        targetSets: Math.max(workingSets.length, prescription.sets),
        targetRepsMin: prescription.min,
        targetRepsMax: prescription.max,
        rationale,
      },
    });
    created += 1;
  }

  return { created, splitDay };
}
