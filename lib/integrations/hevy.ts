import { IntegrationProvider } from "@prisma/client";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { prisma } from "@/lib/prisma";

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

  return { imported, bodyMeasurements: bodyMeasurements.imported };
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

  return { updated, deleted, bodyMeasurements: bodyMeasurements.imported };
}
