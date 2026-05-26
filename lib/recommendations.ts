import { prisma } from "@/lib/prisma";
import { kgToLb, lbToKg } from "@/lib/dates";

const split = ["Push 1", "Pull 1", "Arms", "Legs", "Rest", "Push 2", "Pull 2"];

export function nextSplitDay(lastWorkoutTitle?: string | null) {
  if (!lastWorkoutTitle) {
    return split[0];
  }
  const normalized = lastWorkoutTitle.toLowerCase();
  const index = split.findIndex((day) => normalized.includes(day.toLowerCase()));
  if (index === -1) {
    return split[0];
  }
  return split[(index + 1) % split.length];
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

export async function generateRecommendations(userId: string) {
  const lastWorkout = await prisma.hevyWorkout.findFirst({
    where: { userId },
    orderBy: { startTime: "desc" },
  });
  const splitDay = nextSplitDay(lastWorkout?.title);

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
      const dayKey = set.performedAt.toISOString().slice(0, 10);
      exposures.set(dayKey, [...(exposures.get(dayKey) ?? []), set]);
    }

    const lastThree = Array.from(exposures.values()).slice(0, 3);
    const latest = lastThree[0] ?? [];
    if (!latest.length) {
      continue;
    }

    const exercise = latest[0];
    const workingSets = latest.filter((set) => set.weightKg && set.reps);
    const avgReps =
      workingSets.reduce((sum, set) => sum + (set.reps ?? 0), 0) / Math.max(workingSets.length, 1);
    const maxWeight = Math.max(...workingSets.map((set) => set.weightKg ?? 0));
    const averageRpe =
      workingSets.filter((set) => set.rpe != null).reduce((sum, set) => sum + (set.rpe ?? 0), 0) /
      Math.max(workingSets.filter((set) => set.rpe != null).length, 1);
    const priorBest = Math.max(...lastThree.flat().map((set) => set.estimatedOneRmKg ?? 0));
    const latestBest = Math.max(...latest.map((set) => set.estimatedOneRmKg ?? 0));
    const hitTopRange = avgReps >= 12;
    const tooHard = averageRpe >= 9.5;
    const performanceDrop = priorBest > 0 && latestBest < priorBest * 0.96;

    let targetWeightKg = maxWeight;
    let rationale = `Hold ${displayLb(maxWeight)} and push reps into the 8-12 range.`;

    if (hitTopRange && !tooHard && !performanceDrop) {
      targetWeightKg = roundGymWeightKgFromLb(maxWeight + lbToKg(5));
      rationale = `You averaged ${avgReps.toFixed(1)} reps recently, so increase by one small jump and keep form strict.`;
    } else if (performanceDrop || tooHard) {
      targetWeightKg = roundGymWeightKgFromLb(maxWeight * 0.95);
      rationale = performanceDrop
        ? "Recent estimated strength dipped, so reduce slightly and rebuild clean reps."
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
        targetSets: Math.max(workingSets.length, 3),
        targetRepsMin: 8,
        targetRepsMax: 12,
        rationale,
      },
    });
    created += 1;
  }

  return { created, splitDay };
}
