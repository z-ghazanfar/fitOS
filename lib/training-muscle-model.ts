export type MuscleId =
  | "abs"
  | "adductors"
  | "biceps"
  | "calves"
  | "chest"
  | "forearms"
  | "frontDelts"
  | "glutes"
  | "hamstrings"
  | "lats"
  | "neck"
  | "quads"
  | "rearDelts"
  | "sideDelts"
  | "traps"
  | "triceps";

export type MuscleGroup = "all" | "chest" | "shoulders" | "arms" | "back" | "legs";

// Push-style training zones: blue = maintaining, green = growth, yellow = focus,
// red = at/over the maximum recoverable volume.
export type MuscleZone = "maintaining" | "growth" | "focus" | "max";

export type MuscleDefinition = {
  id: MuscleId;
  name: string;
  group: MuscleGroup[];
  /** Maximum recoverable weekly sets — the ceiling the bars fill toward. */
  maxWeeklySets: number;
  /** Sets that move the muscle from maintaining into the growth zone. */
  growthThreshold: number;
  /** Sets that move the muscle into the high-volume focus zone. */
  focusThreshold: number;
};

export type MuscleCredit = {
  muscleId: MuscleId;
  credit: number;
  role: "primary" | "secondary";
};

export type MuscleVolume = MuscleDefinition & {
  sets: number;
  zone: MuscleZone;
  setsToGrowth: number;
  setsToFocus: number;
  percentOfMax: number;
};

export type TrainingSetForMuscles = {
  exerciseTitle: string;
  setType?: string | null;
  reps?: number | null;
  weightKg?: number | null;
};

export const muscleDefinitions: MuscleDefinition[] = [
  { id: "chest", name: "Chest", group: ["all", "chest"], maxWeeklySets: 20, growthThreshold: 6, focusThreshold: 13 },
  { id: "frontDelts", name: "Front delts", group: ["all", "shoulders"], maxWeeklySets: 14, growthThreshold: 5, focusThreshold: 10 },
  { id: "sideDelts", name: "Side delts", group: ["all", "shoulders"], maxWeeklySets: 22, growthThreshold: 6, focusThreshold: 14 },
  { id: "rearDelts", name: "Rear delts", group: ["all", "shoulders", "back"], maxWeeklySets: 18, growthThreshold: 6, focusThreshold: 12 },
  { id: "biceps", name: "Biceps", group: ["all", "arms"], maxWeeklySets: 18, growthThreshold: 6, focusThreshold: 12 },
  { id: "triceps", name: "Triceps", group: ["all", "arms"], maxWeeklySets: 18, growthThreshold: 6, focusThreshold: 12 },
  { id: "lats", name: "Back", group: ["all", "back"], maxWeeklySets: 22, growthThreshold: 7, focusThreshold: 14 },
  { id: "traps", name: "Traps", group: ["all", "back"], maxWeeklySets: 16, growthThreshold: 5, focusThreshold: 11 },
  { id: "quads", name: "Quads", group: ["all", "legs"], maxWeeklySets: 20, growthThreshold: 6, focusThreshold: 13 },
  { id: "hamstrings", name: "Hamstrings", group: ["all", "legs"], maxWeeklySets: 16, growthThreshold: 5, focusThreshold: 11 },
  { id: "glutes", name: "Glutes", group: ["all", "legs"], maxWeeklySets: 16, growthThreshold: 5, focusThreshold: 11 },
  { id: "calves", name: "Calves", group: ["all", "legs"], maxWeeklySets: 16, growthThreshold: 5, focusThreshold: 11 },
  { id: "abs", name: "Abs", group: ["all"], maxWeeklySets: 16, growthThreshold: 4, focusThreshold: 10 },
  { id: "adductors", name: "Adductors", group: ["all", "legs"], maxWeeklySets: 12, growthThreshold: 4, focusThreshold: 8 },
  { id: "forearms", name: "Forearms", group: ["all", "arms"], maxWeeklySets: 12, growthThreshold: 4, focusThreshold: 8 },
  { id: "neck", name: "Neck", group: ["all"], maxWeeklySets: 10, growthThreshold: 3, focusThreshold: 7 },
];

const orderedRules: Array<{ match: RegExp; credits: MuscleCredit[] }> = [
  { match: /\b(calf|calves)\b/i, credits: [{ muscleId: "calves", credit: 1, role: "primary" }] },
  { match: /\b(adductor|copenhagen)\b/i, credits: [{ muscleId: "adductors", credit: 1, role: "primary" }] },
  { match: /\b(crunch|sit[- ]?up|plank|ab\b|abs\b|leg raise|knee raise|toes to bar|woodchop)\b/i, credits: [{ muscleId: "abs", credit: 1, role: "primary" }] },
  { match: /\b(curl|preacher|hammer)\b/i, credits: [{ muscleId: "biceps", credit: 1, role: "primary" }, { muscleId: "forearms", credit: 0.25, role: "secondary" }] },
  { match: /\b(tricep|triceps|pushdown|skull|french press)\b/i, credits: [{ muscleId: "triceps", credit: 1, role: "primary" }] },
  { match: /\b(lateral raise|lat raise)\b/i, credits: [{ muscleId: "sideDelts", credit: 1, role: "primary" }] },
  { match: /\b(rear delt|reverse fly|face pull)\b/i, credits: [{ muscleId: "rearDelts", credit: 1, role: "primary" }, { muscleId: "traps", credit: 0.35, role: "secondary" }] },
  { match: /\b(overhead press|shoulder press|military press|arnold press)\b/i, credits: [{ muscleId: "frontDelts", credit: 1, role: "primary" }, { muscleId: "sideDelts", credit: 0.45, role: "secondary" }, { muscleId: "triceps", credit: 0.55, role: "secondary" }] },
  { match: /\b(bench|chest press|incline press|push[- ]?up|pec|fly|dip)\b/i, credits: [{ muscleId: "chest", credit: 1, role: "primary" }, { muscleId: "frontDelts", credit: 0.45, role: "secondary" }, { muscleId: "triceps", credit: 0.45, role: "secondary" }] },
  { match: /\b(pulldown|pull[- ]?up|chin[- ]?up|straight arm)\b/i, credits: [{ muscleId: "lats", credit: 1, role: "primary" }, { muscleId: "biceps", credit: 0.45, role: "secondary" }, { muscleId: "rearDelts", credit: 0.25, role: "secondary" }] },
  { match: /\b(row|t[- ]?bar|seal row)\b/i, credits: [{ muscleId: "lats", credit: 0.75, role: "primary" }, { muscleId: "rearDelts", credit: 0.45, role: "secondary" }, { muscleId: "traps", credit: 0.45, role: "secondary" }, { muscleId: "biceps", credit: 0.4, role: "secondary" }] },
  { match: /\b(shrug|upright row)\b/i, credits: [{ muscleId: "traps", credit: 1, role: "primary" }, { muscleId: "sideDelts", credit: 0.35, role: "secondary" }] },
  { match: /\b(leg curl|hamstring curl|nordic)\b/i, credits: [{ muscleId: "hamstrings", credit: 1, role: "primary" }] },
  { match: /\b(romanian|rdl|deadlift|good morning)\b/i, credits: [{ muscleId: "hamstrings", credit: 1, role: "primary" }, { muscleId: "glutes", credit: 0.7, role: "secondary" }, { muscleId: "traps", credit: 0.25, role: "secondary" }] },
  { match: /\b(hip thrust|glute|bridge|kickback)\b/i, credits: [{ muscleId: "glutes", credit: 1, role: "primary" }, { muscleId: "hamstrings", credit: 0.35, role: "secondary" }] },
  { match: /\b(leg extension)\b/i, credits: [{ muscleId: "quads", credit: 1, role: "primary" }] },
  { match: /\b(squat|leg press|lunge|split squat|step[- ]?up|hack squat)\b/i, credits: [{ muscleId: "quads", credit: 1, role: "primary" }, { muscleId: "glutes", credit: 0.65, role: "secondary" }, { muscleId: "hamstrings", credit: 0.3, role: "secondary" }] },
  { match: /\b(wrist|grip|farmer)\b/i, credits: [{ muscleId: "forearms", credit: 1, role: "primary" }, { muscleId: "traps", credit: 0.35, role: "secondary" }] },
  { match: /\b(neck)\b/i, credits: [{ muscleId: "neck", credit: 1, role: "primary" }] },
];

// Map ExerciseDB muscle vocabulary onto the fitOS taxonomy so the targeted muscles
// pulled from the ExerciseDB API can drive set credit when available.
const exerciseDbMuscleMap: Record<string, MuscleId> = {
  pectorals: "chest",
  "upper chest": "chest",
  "serratus anterior": "chest",
  delts: "sideDelts",
  deltoids: "sideDelts",
  shoulders: "sideDelts",
  "front deltoids": "frontDelts",
  "rear deltoids": "rearDelts",
  biceps: "biceps",
  brachialis: "biceps",
  triceps: "triceps",
  lats: "lats",
  "latissimus dorsi": "lats",
  "upper back": "lats",
  back: "lats",
  rhomboids: "lats",
  traps: "traps",
  trapezius: "traps",
  "levator scapulae": "traps",
  abs: "abs",
  abdominals: "abs",
  "lower abs": "abs",
  core: "abs",
  obliques: "abs",
  quads: "quads",
  quadriceps: "quads",
  hamstrings: "hamstrings",
  glutes: "glutes",
  calves: "calves",
  soleus: "calves",
  forearms: "forearms",
  "wrist flexors": "forearms",
  "wrist extensors": "forearms",
  "grip muscles": "forearms",
  adductors: "adductors",
  "inner thighs": "adductors",
  abductors: "glutes",
  spine: "lats",
  "lower back": "lats",
  neck: "neck",
  sternocleidomastoid: "neck",
};

export function creditsFromExerciseDbMuscles(target: string[], secondary: string[]): MuscleCredit[] {
  const credits = new Map<MuscleId, MuscleCredit>();
  const add = (name: string, credit: number, role: "primary" | "secondary") => {
    const id = exerciseDbMuscleMap[name.toLowerCase().trim()];
    if (!id) return;
    const existing = credits.get(id);
    if (!existing || credit > existing.credit) credits.set(id, { muscleId: id, credit, role });
  };
  for (const muscle of target) add(muscle, 1, "primary");
  for (const muscle of secondary) add(muscle, 0.4, "secondary");
  return Array.from(credits.values());
}

export function inferMuscleCredits(exerciseTitle: string): MuscleCredit[] {
  const rule = orderedRules.find((item) => item.match.test(exerciseTitle));
  return rule?.credits ?? [];
}

// ── Adaptive volume targets ────────────────────────────────────────────────
// The baseline landmarks above map onto the standard volume-landmark framework
// (growthThreshold ≈ MEV, focusThreshold ≈ MAV, maxWeeklySets ≈ MRV). Instead of
// using one flat number for everyone (Push's "11 for everything"), we scale each
// muscle's landmarks by the lifter's goal/phase and, crucially, calibrate the
// ceiling against the volume they actually recover from in their own logs.

export type ExperienceLevel = "beginner" | "intermediate" | "advanced";
export type VolumeGoal = "cut" | "maintain" | "recomp" | "grow";

const goalMultiplier: Record<VolumeGoal, number> = {
  cut: 0.8,
  maintain: 0.85,
  recomp: 1,
  grow: 1.15,
};

const experienceMultiplier: Record<ExperienceLevel, number> = {
  beginner: 0.85,
  intermediate: 1,
  advanced: 1.15,
};

export function volumeGoalFromCoachGoal(goal: string | null | undefined): VolumeGoal {
  switch (goal) {
    case "CUT":
      return "cut";
    case "MAINTAIN":
      return "maintain";
    case "LEAN_BULK":
      return "grow";
    default:
      return "recomp";
  }
}

export function experienceFromPhase(phase: string | null | undefined): ExperienceLevel {
  const value = (phase ?? "").toLowerCase();
  if (value.includes("advanced")) return "advanced";
  if (value.includes("beginner") || value.includes("novice")) return "beginner";
  return "intermediate";
}

export type AdaptiveTargetInput = {
  goal?: VolumeGoal;
  experience?: ExperienceLevel;
  // The lifter's own recoverable weekly volume per muscle (e.g. a high percentile
  // of trailing weekly working sets). Used to stretch the ceiling toward reality.
  capacity?: Partial<Record<MuscleId, number>>;
};

export function buildAdaptiveMuscleTargets(input: AdaptiveTargetInput = {}): MuscleDefinition[] {
  const goal = input.goal ?? "recomp";
  const experience = input.experience ?? "intermediate";
  const scale = goalMultiplier[goal] * experienceMultiplier[experience];

  return muscleDefinitions.map((muscle) => {
    const growth = Math.max(3, Math.round(muscle.growthThreshold * scale));
    let focus = Math.max(growth + 2, Math.round(muscle.focusThreshold * scale));
    let max = Math.max(focus + 2, Math.round(muscle.maxWeeklySets * scale));

    // Calibrate the ceiling to the volume this lifter actually sustains. If they
    // routinely log more than the scaled MRV while staying healthy, that is their
    // real capacity — let the ceiling and focus band grow toward it.
    const capacity = input.capacity?.[muscle.id];
    if (capacity && capacity > max) {
      max = Math.min(Math.ceil(capacity) + 2, Math.round(muscle.maxWeeklySets * 1.6));
      focus = Math.max(focus, Math.round(max * 0.7));
    }

    return { ...muscle, growthThreshold: growth, focusThreshold: focus, maxWeeklySets: max };
  });
}

// Push gradient: each set bar is colored by where it falls within the muscle's
// volume range, transitioning blue → green → yellow → orange toward the ceiling.
export function barColor(index: number, sets: number, max: number): string {
  if (index >= sets) return "var(--push-empty)";
  const p = (index + 1) / max;
  if (p <= 0.3) return "var(--blue)";
  if (p <= 0.55) return "var(--green)";
  if (p <= 0.85) return "var(--yellow)";
  return "var(--orange)";
}

export function bodyFillColor(volume: { sets: number; maxWeeklySets: number } | undefined): string {
  if (!volume || volume.sets <= 0) return "var(--push-muscle-idle)";
  return barColor(volume.sets - 1, volume.sets, volume.maxWeeklySets);
}

function classifyZone(def: MuscleDefinition, sets: number): MuscleZone {
  if (sets >= def.maxWeeklySets) return "max";
  if (sets >= def.focusThreshold) return "focus";
  if (sets >= def.growthThreshold) return "growth";
  return "maintaining";
}

function toVolume(def: MuscleDefinition, rawSets: number): MuscleVolume {
  const sets = Math.round(rawSets);
  return {
    ...def,
    sets,
    zone: classifyZone(def, sets),
    setsToGrowth: Math.max(def.growthThreshold - sets, 0),
    setsToFocus: Math.max(def.focusThreshold - sets, 0),
    percentOfMax: Math.min(sets / def.maxWeeklySets, 1.25),
  };
}

export type CreditResolver = (exerciseTitle: string) => MuscleCredit[];

export function summarizeMuscleVolumes(
  sets: TrainingSetForMuscles[],
  definitions: MuscleDefinition[] = muscleDefinitions,
  resolver: CreditResolver = inferMuscleCredits,
): MuscleVolume[] {
  const totals = new Map<MuscleId, number>();
  for (const set of sets) {
    if (!isWorkingSet(set)) continue;
    for (const credit of resolver(set.exerciseTitle)) {
      totals.set(credit.muscleId, (totals.get(credit.muscleId) ?? 0) + credit.credit);
    }
  }
  return definitions.map((muscle) => toVolume(muscle, totals.get(muscle.id) ?? 0));
}

export function projectMuscleVolumes(
  current: MuscleVolume[],
  plannedExercises: Array<{ exerciseTitle: string; targetSets: number }>,
  definitions: MuscleDefinition[] = muscleDefinitions,
  resolver: CreditResolver = inferMuscleCredits,
): MuscleVolume[] {
  const totals = new Map<MuscleId, number>();
  for (const muscle of current) totals.set(muscle.id, muscle.sets);
  for (const exercise of plannedExercises) {
    for (const credit of resolver(exercise.exerciseTitle)) {
      totals.set(credit.muscleId, (totals.get(credit.muscleId) ?? 0) + exercise.targetSets * credit.credit);
    }
  }
  return definitions.map((muscle) => toVolume(muscle, totals.get(muscle.id) ?? 0));
}

// Robust per-muscle weekly capacity from trailing history: buckets working sets
// into ISO weeks, then takes a high percentile of the weekly set counts so a
// single huge week doesn't distort the lifter's true sustained volume.
export function computeMuscleCapacity(
  sets: Array<TrainingSetForMuscles & { performedAt: Date }>,
  resolver: CreditResolver = inferMuscleCredits,
): Partial<Record<MuscleId, number>> {
  const weekly = new Map<string, Map<MuscleId, number>>();
  for (const set of sets) {
    if (!isWorkingSet(set)) continue;
    const weekKey = isoWeekKey(set.performedAt);
    const bucket = weekly.get(weekKey) ?? new Map<MuscleId, number>();
    for (const credit of resolver(set.exerciseTitle)) {
      bucket.set(credit.muscleId, (bucket.get(credit.muscleId) ?? 0) + credit.credit);
    }
    weekly.set(weekKey, bucket);
  }

  const perMuscle = new Map<MuscleId, number[]>();
  for (const bucket of weekly.values()) {
    for (const [muscle, value] of bucket) {
      perMuscle.set(muscle, [...(perMuscle.get(muscle) ?? []), value]);
    }
  }

  const capacity: Partial<Record<MuscleId, number>> = {};
  for (const [muscle, values] of perMuscle) {
    const sorted = values.sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75));
    capacity[muscle] = sorted[idx];
  }
  return capacity;
}

function isoWeekKey(date: Date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((+d - +yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${week}`;
}

function isWorkingSet(set: TrainingSetForMuscles) {
  return Boolean(
    set.reps &&
      set.reps > 0 &&
      (set.weightKg == null || set.weightKg >= 0) &&
      (!set.setType || ["normal", "failure"].includes(set.setType)),
  );
}
