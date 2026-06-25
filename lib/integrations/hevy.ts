import { IntegrationProvider } from "@prisma/client";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { prisma } from "@/lib/prisma";
import { movementKey } from "@/lib/movement";

const baseUrl = "https://api.hevyapp.com";

type HevyWorkout = {
  id: string;
  title?: string;
  routine_id?: string | null;
  start_time: string;
  end_time?: string | null;
  updated_at?: string | null;
  exercises?: Array<{
    index?: number;
    title?: string;
    exercise_template_id?: string | null;
    sets?: Array<{
      index?: number;
      type?: string;
      weight_kg?: number | null;
      reps?: number | null;
      rpe?: number | null;
    }>;
  }>;
};

type WorkoutEvent =
  | { type: "updated"; workout: HevyWorkout }
  | { type: "deleted"; id: string; deleted_at?: string };

type PaginatedWorkoutEvents = {
  page?: number;
  page_count?: number;
  events?: WorkoutEvent[];
  workout_events?: WorkoutEvent[];
};

type HevyBodyMeasurement = {
  date: string;
  weight_kg?: number | null;
  lean_mass_kg?: number | null;
  fat_percent?: number | null;
  [key: string]: unknown;
};

type PaginatedBodyMeasurements = {
  page?: number;
  page_count?: number;
  body_measurements?: HevyBodyMeasurement[];
};

type HevyRoutineSet = {
  index?: number;
  type?: string;
  weight_kg?: number | null;
  reps?: number | null;
  rpe?: number | null;
  rep_range?: { start?: number | null; end?: number | null } | null;
};

type HevyRoutineExercise = {
  index?: number;
  title?: string;
  notes?: string | null;
  exercise_template_id?: string | null;
  supersets_id?: number | null;
  superset_id?: number | null;
  sets?: HevyRoutineSet[];
};

type HevyRoutine = {
  id: string;
  title?: string;
  folder_id?: number | string | null;
  updated_at?: string | null;
  exercises?: HevyRoutineExercise[];
};

type PaginatedRoutines = {
  page?: number;
  page_count?: number;
  routines?: HevyRoutine[];
};

type HevyRoutineFolder = {
  id: number | string;
  index?: number | null;
  title?: string | null;
};

type PaginatedRoutineFolders = {
  page?: number;
  page_count?: number;
  routine_folders?: HevyRoutineFolder[];
};

async function getHevyApiKey(userId: string) {
  const token = await prisma.integrationToken.findUnique({
    where: { userId_provider: { userId, provider: IntegrationProvider.HEVY } },
  });

  if (!token?.apiKeyEncrypted) {
    throw new Error("Hevy API key is not configured.");
  }

  return decryptSecret(token.apiKeyEncrypted);
}

async function hevyFetch<T>(userId: string, path: string): Promise<T> {
  const apiKey = await getHevyApiKey(userId);
  const response = await fetch(`${baseUrl}${path}`, {
    headers: {
      "api-key": apiKey,
      accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Hevy request failed: ${response.status} ${await response.text()}`);
  }

  return response.json() as Promise<T>;
}

export async function saveHevyApiKey(userId: string, apiKey: string) {
  return prisma.integrationToken.upsert({
    where: { userId_provider: { userId, provider: IntegrationProvider.HEVY } },
    update: { apiKeyEncrypted: encryptSecret(apiKey) },
    create: {
      userId,
      provider: IntegrationProvider.HEVY,
      apiKeyEncrypted: encryptSecret(apiKey),
    },
  });
}

function estimateOneRepMax(weightKg?: number | null, reps?: number | null) {
  if (!weightKg || !reps || reps < 1) {
    return null;
  }
  return weightKg * (1 + reps / 30);
}

function bodyMeasurementTimestamp(date: string) {
  return new Date(`${date}T12:00:00.000Z`);
}

async function upsertBodyMeasurement(userId: string, measurement: HevyBodyMeasurement) {
  if (!measurement.date || measurement.weight_kg == null) {
    return false;
  }

  const measuredAt = bodyMeasurementTimestamp(measurement.date);

  await prisma.bodyWeightLog.upsert({
    where: {
      userId_measuredAt_source: {
        userId,
        measuredAt,
        source: "hevy_body_measurement",
      },
    },
    update: {
      weightKg: measurement.weight_kg,
      leanMassKg: measurement.lean_mass_kg ?? null,
      fatPercent: measurement.fat_percent ?? null,
      rawMeasurement: measurement as never,
    },
    create: {
      userId,
      measuredAt,
      weightKg: measurement.weight_kg,
      leanMassKg: measurement.lean_mass_kg ?? null,
      fatPercent: measurement.fat_percent ?? null,
      rawMeasurement: measurement as never,
      source: "hevy_body_measurement",
    },
  });

  return true;
}

async function upsertWorkout(userId: string, workout: HevyWorkout) {
  const saved = await prisma.hevyWorkout.upsert({
    where: { userId_externalId: { userId, externalId: workout.id } },
    update: {
      title: workout.title ?? "Untitled workout",
      routineId: workout.routine_id ?? null,
      startTime: new Date(workout.start_time),
      endTime: workout.end_time ? new Date(workout.end_time) : null,
      updatedAtExternal: workout.updated_at ? new Date(workout.updated_at) : null,
      raw: workout as never,
    },
    create: {
      userId,
      externalId: workout.id,
      title: workout.title ?? "Untitled workout",
      routineId: workout.routine_id ?? null,
      startTime: new Date(workout.start_time),
      endTime: workout.end_time ? new Date(workout.end_time) : null,
      updatedAtExternal: workout.updated_at ? new Date(workout.updated_at) : null,
      raw: workout as never,
    },
  });

  for (const exercise of workout.exercises ?? []) {
    for (const set of exercise.sets ?? []) {
      const weightKg = set.weight_kg ?? null;
      const reps = set.reps == null ? null : Math.round(set.reps);
      const volumeKg = weightKg && reps ? weightKg * reps : null;
      const exerciseIndex = exercise.index ?? 0;
      const setIndex = set.index ?? 0;

      await prisma.hevyExerciseSet.upsert({
        where: {
          workoutId_exerciseIndex_setIndex: {
            workoutId: saved.id,
            exerciseIndex,
            setIndex,
          },
        },
        update: {
          workoutTitle: saved.title,
          routineId: saved.routineId,
          performedAt: saved.startTime,
          exerciseTemplateId: exercise.exercise_template_id ?? null,
          exerciseTitle: exercise.title ?? "Untitled exercise",
          setType: set.type ?? "normal",
          weightKg,
          reps,
          rpe: set.rpe ?? null,
          volumeKg,
          estimatedOneRmKg: estimateOneRepMax(weightKg, reps),
        },
        create: {
          userId,
          workoutId: saved.id,
          externalWorkoutId: saved.externalId,
          workoutTitle: saved.title,
          routineId: saved.routineId,
          performedAt: saved.startTime,
          exerciseIndex,
          setIndex,
          exerciseTemplateId: exercise.exercise_template_id ?? null,
          exerciseTitle: exercise.title ?? "Untitled exercise",
          setType: set.type ?? "normal",
          weightKg,
          reps,
          rpe: set.rpe ?? null,
          volumeKg,
          estimatedOneRmKg: estimateOneRepMax(weightKg, reps),
        },
      });
    }
  }
}

function parseRoutineExercise(exercise: HevyRoutineExercise, index: number) {
  const rawSets = exercise.sets ?? [];
  const sets = rawSets.map((set, i) => {
    const repStart = set.rep_range?.start ?? set.reps ?? null;
    const repEnd = set.rep_range?.end ?? set.reps ?? null;
    return {
      index: set.index ?? i,
      type: set.type ?? "normal",
      weightKg: set.weight_kg ?? null,
      reps: set.reps ?? null,
      repStart,
      repEnd,
      rpe: set.rpe ?? null,
    };
  });

  const workingSets = sets.filter((set) => set.type !== "warmup");
  const repTargets = workingSets
    .map((set) => [set.repStart, set.repEnd])
    .flat()
    .filter((value): value is number => typeof value === "number" && value > 0);
  const rpeValues = workingSets.map((set) => set.rpe).filter((value): value is number => typeof value === "number");

  return {
    exerciseIndex: exercise.index ?? index,
    exerciseTemplateId: exercise.exercise_template_id ?? null,
    exerciseTitle: exercise.title ?? "Untitled exercise",
    movementKey: movementKey(exercise.title ?? ""),
    supersetId: exercise.supersets_id ?? exercise.superset_id ?? null,
    notes: exercise.notes ?? null,
    setCount: workingSets.length,
    repLow: repTargets.length ? Math.min(...repTargets) : null,
    repHigh: repTargets.length ? Math.max(...repTargets) : null,
    rpe: rpeValues.length ? rpeValues[0] : null,
    sets,
  };
}

export async function syncHevyRoutines(userId: string) {
  // Folder titles + ordering give us a stable, user-defined sequence for the split.
  const folders = new Map<string, { title: string | null; index: number }>();
  try {
    let folderPage = 1;
    let folderPageCount = 1;
    do {
      const response = await hevyFetch<PaginatedRoutineFolders>(userId, `/v1/routine_folders?page=${folderPage}&pageSize=10`);
      folderPageCount = response.page_count ?? 1;
      for (const folder of response.routine_folders ?? []) {
        folders.set(String(folder.id), { title: folder.title ?? null, index: folder.index ?? 0 });
      }
      folderPage += 1;
    } while (folderPage <= folderPageCount);
  } catch {
    // Folders are optional; routines without folders still sync.
  }

  const fetched: HevyRoutine[] = [];
  let page = 1;
  let pageCount = 1;
  do {
    const response = await hevyFetch<PaginatedRoutines>(userId, `/v1/routines?page=${page}&pageSize=10`);
    pageCount = response.page_count ?? 1;
    fetched.push(...(response.routines ?? []));
    page += 1;
  } while (page <= pageCount);

  let imported = 0;
  for (let position = 0; position < fetched.length; position += 1) {
    const routine = fetched[position];
    const folder = routine.folder_id != null ? folders.get(String(routine.folder_id)) : undefined;
    // Order by folder index first (keeps folder grouping), then by API order.
    const orderIndex = (folder?.index ?? 0) * 1000 + position;

    const saved = await prisma.hevyRoutine.upsert({
      where: { userId_externalId: { userId, externalId: routine.id } },
      update: {
        title: routine.title ?? "Untitled routine",
        folderId: routine.folder_id != null ? String(routine.folder_id) : null,
        folderTitle: folder?.title ?? null,
        orderIndex,
        updatedAtExternal: routine.updated_at ? new Date(routine.updated_at) : null,
        raw: routine as never,
      },
      create: {
        userId,
        externalId: routine.id,
        title: routine.title ?? "Untitled routine",
        folderId: routine.folder_id != null ? String(routine.folder_id) : null,
        folderTitle: folder?.title ?? null,
        orderIndex,
        updatedAtExternal: routine.updated_at ? new Date(routine.updated_at) : null,
        raw: routine as never,
      },
    });

    // Replace exercises wholesale so adds/removes/reorders in Hevy become ground truth.
    await prisma.hevyRoutineExercise.deleteMany({ where: { routineId: saved.id } });
    const parsed = (routine.exercises ?? []).map((exercise, index) => parseRoutineExercise(exercise, index));
    if (parsed.length) {
      await prisma.hevyRoutineExercise.createMany({
        data: parsed.map((exercise) => ({
          userId,
          routineId: saved.id,
          exerciseIndex: exercise.exerciseIndex,
          exerciseTemplateId: exercise.exerciseTemplateId,
          exerciseTitle: exercise.exerciseTitle,
          movementKey: exercise.movementKey,
          supersetId: exercise.supersetId,
          notes: exercise.notes,
          setCount: exercise.setCount,
          repLow: exercise.repLow,
          repHigh: exercise.repHigh,
          rpe: exercise.rpe,
          sets: exercise.sets as never,
        })),
      });
    }
    imported += 1;
  }

  // Drop routines that no longer exist in Hevy.
  const keepIds = fetched.map((routine) => routine.id);
  await prisma.hevyRoutine.deleteMany({
    where: { userId, externalId: keepIds.length ? { notIn: keepIds } : undefined },
  });

  return { routines: imported };
}

export async function syncHevyBodyMeasurements(userId: string) {
  let page = 1;
  let imported = 0;
  let pageCount = 1;

  do {
    const response = await hevyFetch<PaginatedBodyMeasurements>(userId, `/v1/body_measurements?page=${page}&pageSize=10`);

    pageCount = response.page_count ?? 1;
    for (const measurement of response.body_measurements ?? []) {
      if (await upsertBodyMeasurement(userId, measurement)) {
        imported += 1;
      }
    }

    page += 1;
  } while (page <= pageCount);

  return { imported };
}

export async function syncHevyBackfill(userId: string) {
  let page = 1;
  let imported = 0;
  let pageCount = 1;

  do {
    const response = await hevyFetch<{
      page: number;
      page_count: number;
      workouts: HevyWorkout[];
    }>(userId, `/v1/workouts?page=${page}&pageSize=10`);

    pageCount = response.page_count;
    for (const workout of response.workouts) {
      await upsertWorkout(userId, workout);
      imported += 1;
    }

    page += 1;
  } while (page <= pageCount);

  await prisma.syncState.upsert({
    where: { userId_provider: { userId, provider: IntegrationProvider.HEVY } },
    update: { lastSyncedAt: new Date(), cursor: new Date().toISOString() },
    create: {
      userId,
      provider: IntegrationProvider.HEVY,
      lastSyncedAt: new Date(),
      cursor: new Date().toISOString(),
    },
  });

  const bodyMeasurements = await syncHevyBodyMeasurements(userId);
  const routines = await syncHevyRoutines(userId).catch((error) => {
    console.error("[hevy] routine sync failed", { userId, message: error instanceof Error ? error.message : "unknown" });
    return { routines: 0 };
  });

  return { imported, bodyMeasurements: bodyMeasurements.imported, routines: routines.routines };
}

export async function syncHevyEvents(userId: string) {
  const state = await prisma.syncState.findUnique({
    where: { userId_provider: { userId, provider: IntegrationProvider.HEVY } },
  });
  const since = encodeURIComponent(state?.cursor ?? "1970-01-01T00:00:00Z");
  let page = 1;
  let pageCount = 1;
  let updated = 0;
  let deleted = 0;

  do {
    const response = await hevyFetch<PaginatedWorkoutEvents>(
      userId,
      `/v1/workouts/events?page=${page}&pageSize=10&since=${since}`,
    );

    pageCount = response.page_count ?? 1;
    const events = Array.isArray(response.events)
      ? response.events
      : Array.isArray(response.workout_events)
        ? response.workout_events
        : [];

    for (const event of events) {
      if (event.type === "updated") {
        await upsertWorkout(userId, event.workout);
        updated += 1;
      } else {
        const workout = await prisma.hevyWorkout.findUnique({
          where: { userId_externalId: { userId, externalId: event.id } },
        });
        if (workout) {
          await prisma.hevyWorkout.delete({ where: { id: workout.id } });
          deleted += 1;
        }
      }
    }
    page += 1;
  } while (page <= pageCount);

  const cursor = new Date().toISOString();
  await prisma.syncState.upsert({
    where: { userId_provider: { userId, provider: IntegrationProvider.HEVY } },
    update: { lastSyncedAt: new Date(), cursor },
    create: { userId, provider: IntegrationProvider.HEVY, lastSyncedAt: new Date(), cursor },
  });

  const bodyMeasurements = await syncHevyBodyMeasurements(userId);
  const routines = await syncHevyRoutines(userId).catch((error) => {
    console.error("[hevy] routine sync failed", { userId, message: error instanceof Error ? error.message : "unknown" });
    return { routines: 0 };
  });

  return { updated, deleted, bodyMeasurements: bodyMeasurements.imported, routines: routines.routines };
}
