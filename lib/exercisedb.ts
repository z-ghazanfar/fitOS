import cacheJson from "@/lib/data/exercisedb-cache.json";

// ExerciseDB (https://oss.exercisedb.dev) is the source of exercise imagery and
// targeted muscles. We resolve the lifts you actually log in Hevy against a cached
// snapshot (see scripts/seed-exercisedb-cache.mjs) so renders stay fast and offline.
export type ExerciseDbEntry = {
  exerciseId: string | null;
  name: string;
  gifUrl: string | null;
  target: string[];
  secondary: string[];
  bodyParts: string[];
  instructions: string[];
  sourceTitle?: string;
};

const cache = cacheJson as Record<string, ExerciseDbEntry>;

export function normalizeExerciseTitle(value: string): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function resolveExerciseDb(title: string): ExerciseDbEntry | null {
  const entry = cache[normalizeExerciseTitle(title)];
  return entry?.gifUrl ? entry : entry ?? null;
}

export type ExerciseMediaResolved = {
  url: string | null;
  isGif: boolean;
  target: string[];
  secondary: string[];
  instructions: string[];
  exerciseId: string | null;
};

export function resolveExerciseMedia(title: string): ExerciseMediaResolved {
  const entry = resolveExerciseDb(title);
  return {
    url: entry?.gifUrl ?? null,
    isGif: Boolean(entry?.gifUrl && entry.gifUrl.endsWith(".gif")),
    target: entry?.target ?? [],
    secondary: entry?.secondary ?? [],
    instructions: entry?.instructions ?? [],
    exerciseId: entry?.exerciseId ?? null,
  };
}
