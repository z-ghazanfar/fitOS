import { prisma } from "@/lib/prisma";
import { lbToKg, kgToLb } from "@/lib/dates";
import { movementKey } from "@/lib/movement";

export type RoutineSetScheme = {
  index: number;
  type: string;
  weightKg: number | null;
  reps: number | null;
  repStart: number | null;
  repEnd: number | null;
  rpe: number | null;
};

export type RoutineExercise = {
  id: string;
  exerciseIndex: number;
  exerciseTemplateId: string | null;
  exerciseTitle: string;
  movementKey: string;
  setCount: number;
  repLow: number | null;
  repHigh: number | null;
  rpe: number | null;
  sets: RoutineSetScheme[];
};

export type Routine = {
  id: string;
  externalId: string;
  title: string;
  folderTitle: string | null;
  orderIndex: number;
  exercises: RoutineExercise[];
};

export type SetPrescriptionKind = "heavy" | "backoff" | "normal";

export type SetPrescription = {
  kind: SetPrescriptionKind;
  weightKg: number | null;
  repLow: number;
  repHigh: number;
  rpe: number | null;
};

export async function getOrderedRoutines(userId: string): Promise<Routine[]> {
  const routines = await prisma.hevyRoutine.findMany({
    where: { userId },
    orderBy: { orderIndex: "asc" },
    include: { exercises: { orderBy: { exerciseIndex: "asc" } } },
  });

  return routines.map((routine) => ({
    id: routine.id,
    externalId: routine.externalId,
    title: routine.title,
    folderTitle: routine.folderTitle,
    orderIndex: routine.orderIndex,
    exercises: routine.exercises.map((exercise) => ({
      id: exercise.id,
      exerciseIndex: exercise.exerciseIndex,
      exerciseTemplateId: exercise.exerciseTemplateId,
      exerciseTitle: exercise.exerciseTitle,
      movementKey: exercise.movementKey,
      setCount: exercise.setCount,
      repLow: exercise.repLow,
      repHigh: exercise.repHigh,
      rpe: exercise.rpe,
      sets: (exercise.sets as RoutineSetScheme[] | null) ?? [],
    })),
  }));
}

type WorkoutLite = { title: string; routineId: string | null; startTime: Date };

// Order-based rotation: find the routine that matches the most recent completed
// workout, then advance to the next routine in the user's sequence.
export function resolveNextRoutine(routines: Routine[], recentWorkouts: WorkoutLite[]): Routine | null {
  if (!routines.length) return null;
  if (!recentWorkouts.length) return routines[0];

  for (const workout of recentWorkouts) {
    const matchIndex = matchRoutineIndex(routines, workout);
    if (matchIndex >= 0) {
      return routines[(matchIndex + 1) % routines.length];
    }
  }

  return routines[0];
}

function matchRoutineIndex(routines: Routine[], workout: WorkoutLite): number {
  const byId = routines.findIndex((routine) => workout.routineId && routine.externalId === workout.routineId);
  if (byId >= 0) return byId;

  const normalizedTitle = workout.title?.toLowerCase().trim() ?? "";
  if (!normalizedTitle) return -1;
  const byExactTitle = routines.findIndex((routine) => routine.title.toLowerCase().trim() === normalizedTitle);
  if (byExactTitle >= 0) return byExactTitle;

  return routines.findIndex(
    (routine) =>
      normalizedTitle.includes(routine.title.toLowerCase().trim()) ||
      routine.title.toLowerCase().trim().includes(normalizedTitle),
  );
}

export function routineMatchesWorkoutTitle(routine: Routine, title?: string | null): boolean {
  const normalized = title?.toLowerCase().trim() ?? "";
  if (!normalized) return false;
  const routineTitle = routine.title.toLowerCase().trim();
  return normalized === routineTitle || normalized.includes(routineTitle) || routineTitle.includes(normalized);
}

function roundGymWeightKg(valueKg: number) {
  return lbToKg(Math.round(kgToLb(valueKg) / 5) * 5);
}

// Build a per-set prescription that respects the lifter's actual scheme: heavy
// working sets at the top weight (reps near the low end, RIR ~1-2) plus any
// higher-rep set in the routine treated as a back-off set to failure.
export function buildSetPlan(
  exercise: Pick<RoutineExercise, "sets" | "repLow" | "repHigh" | "rpe">,
  topWeightKg: number | null,
): SetPrescription[] {
  const working = (exercise.sets ?? []).filter((set) => set.type !== "warmup");

  if (!working.length) {
    // No routine scheme: fall back to a sensible default (3 working sets).
    const low = exercise.repLow ?? 8;
    const high = exercise.repHigh ?? 12;
    return [
      { kind: "heavy", weightKg: topWeightKg, repLow: low, repHigh: low, rpe: 8 },
      { kind: "heavy", weightKg: topWeightKg, repLow: low, repHigh: low, rpe: 9 },
      { kind: "backoff", weightKg: topWeightKg ? roundGymWeightKg(topWeightKg * 0.85) : null, repLow: high, repHigh: high, rpe: 10 },
    ];
  }

  const repStarts = working
    .map((set) => set.repStart ?? set.reps)
    .filter((value): value is number => typeof value === "number" && value > 0);
  const baseRep = repStarts.length ? Math.min(...repStarts) : 8;
  const anyBackoff = working.some((set) => (set.repStart ?? set.reps ?? baseRep) >= baseRep + 3);

  return working.map((set) => {
    const low = set.repStart ?? set.reps ?? baseRep;
    const high = set.repEnd ?? set.reps ?? low;
    const isBackoff = low >= baseRep + 3;
    const weightKg = topWeightKg
      ? isBackoff
        ? roundGymWeightKg(topWeightKg * 0.85)
        : topWeightKg
      : set.weightKg ?? null;
    return {
      kind: isBackoff ? "backoff" : anyBackoff ? "heavy" : "normal",
      weightKg,
      repLow: low,
      repHigh: high,
      rpe: set.rpe ?? (isBackoff ? 10 : 9),
    } satisfies SetPrescription;
  });
}

export { movementKey };
