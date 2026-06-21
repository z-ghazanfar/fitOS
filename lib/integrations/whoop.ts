import crypto from "node:crypto";
import { IntegrationProvider, Prisma } from "@prisma/client";
import { addUtcDays, startOfUtcDay } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret, timingSafeEqualText } from "@/lib/security/crypto";

const apiBase = "https://api.prod.whoop.com/developer";
const tokenUrl = "https://api.prod.whoop.com/oauth/oauth2/token";
const authUrl = "https://api.prod.whoop.com/oauth/oauth2/auth";
const scopes = [
  "offline",
  "read:recovery",
  "read:cycles",
  "read:workout",
  "read:sleep",
  "read:profile",
  "read:body_measurement",
].join(" ");

type WhoopTokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
};

type WhoopProfile = {
  user_id?: number | string;
  email?: string;
  first_name?: string;
  last_name?: string;
};

type WhoopCollection<T extends Record<string, unknown>> = {
  records?: T[];
  next_token?: string;
};

function whoopConfig() {
  const clientId = process.env.WHOOP_CLIENT_ID;
  const clientSecret = process.env.WHOOP_CLIENT_SECRET;
  const redirectUri = process.env.WHOOP_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("WHOOP_CLIENT_ID, WHOOP_CLIENT_SECRET, and WHOOP_REDIRECT_URI are required.");
  }

  return { clientId, clientSecret, redirectUri };
}

export function createWhoopAuthorizationUrl(state: string) {
  const { clientId, redirectUri } = whoopConfig();
  const url = new URL(authUrl);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes);
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeWhoopCode(userId: string, code: string) {
  const { clientId, clientSecret, redirectUri } = whoopConfig();
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
  });

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) {
    throw new Error(`WHOOP token exchange failed: ${response.status} ${await response.text()}`);
  }

  const token = (await response.json()) as WhoopTokenResponse;
  await saveWhoopToken(userId, token);
  await syncWhoopAccountIdentity(userId).catch((error) => {
    console.error("[whoop] Failed to store WHOOP account identity", {
      userId,
      message: error instanceof Error ? error.message : "Unknown error",
    });
  });
}

async function saveWhoopToken(userId: string, token: WhoopTokenResponse) {
  const expiresAt = token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null;
  const existing = await prisma.integrationToken.findUnique({
    where: { userId_provider: { userId, provider: IntegrationProvider.WHOOP } },
  });

  return prisma.integrationToken.upsert({
    where: { userId_provider: { userId, provider: IntegrationProvider.WHOOP } },
    update: {
      accessTokenEncrypted: encryptSecret(token.access_token),
      refreshTokenEncrypted: token.refresh_token
        ? encryptSecret(token.refresh_token)
        : existing?.refreshTokenEncrypted,
      scope: token.scope ?? scopes,
      expiresAt,
    },
    create: {
      userId,
      provider: IntegrationProvider.WHOOP,
      accessTokenEncrypted: encryptSecret(token.access_token),
      refreshTokenEncrypted: token.refresh_token ? encryptSecret(token.refresh_token) : null,
      scope: token.scope ?? scopes,
      expiresAt,
    },
  });
}

export async function syncWhoopAccountIdentity(userId: string) {
  const profile = await whoopFetch<WhoopProfile>(userId, "/v2/user/profile/basic");
  const externalAccountId = profile.user_id == null ? null : String(profile.user_id);
  if (!externalAccountId) {
    return profile;
  }

  await prisma.integrationToken.update({
    where: { userId_provider: { userId, provider: IntegrationProvider.WHOOP } },
    data: {
      externalAccountId,
      metadata: {
        ...(profile.email ? { email: profile.email } : {}),
        ...(profile.first_name ? { firstName: profile.first_name } : {}),
        ...(profile.last_name ? { lastName: profile.last_name } : {}),
      } as never,
    },
  });

  return profile;
}

async function getAccessToken(userId: string) {
  const token = await prisma.integrationToken.findUnique({
    where: { userId_provider: { userId, provider: IntegrationProvider.WHOOP } },
  });

  if (!token?.accessTokenEncrypted) {
    throw new Error("WHOOP is not connected.");
  }

  if (!token.expiresAt || token.expiresAt.getTime() > Date.now() + 60_000) {
    return decryptSecret(token.accessTokenEncrypted);
  }

  if (!token.refreshTokenEncrypted) {
    throw new Error("WHOOP authorization expired. Reconnect WHOOP in Settings.");
  }

  const { clientId, clientSecret } = whoopConfig();
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: decryptSecret(token.refreshTokenEncrypted),
    }),
  });

  if (!response.ok) {
    throw new Error(`WHOOP refresh failed: ${response.status} ${await response.text()}`);
  }

  const refreshed = (await response.json()) as WhoopTokenResponse;
  await saveWhoopToken(userId, refreshed);
  return refreshed.access_token;
}

async function whoopFetch<T>(userId: string, path: string): Promise<T> {
  const accessToken = await getAccessToken(userId);
  const response = await fetch(`${apiBase}${path}`, {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`WHOOP request failed: ${response.status} ${await response.text()}`);
  }

  return response.json() as Promise<T>;
}

async function fetchWhoopCollection<T extends Record<string, unknown>>(
  userId: string,
  path: string,
  params: Record<string, string>,
) {
  const records: T[] = [];
  let nextToken: string | undefined;

  do {
    const url = new URL(`${apiBase}${path}`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    if (nextToken) {
      url.searchParams.set("nextToken", nextToken);
    }

    const accessToken = await getAccessToken(userId);
    const response = await fetch(url.toString(), {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`WHOOP request failed: ${response.status} ${await response.text()}`);
    }

    const page = (await response.json()) as WhoopCollection<T>;
    records.push(...(page.records ?? []));
    nextToken = page.next_token || undefined;
  } while (nextToken);

  return records;
}

function scoreNumber(record: Record<string, unknown>, key: string) {
  const score = record.score as Record<string, unknown> | undefined;
  const value = score?.[key];
  return typeof value === "number" ? value : null;
}

function recordDate(record: Record<string, unknown>) {
  const sleep = record.sleep as Record<string, unknown> | undefined;
  const start =
    (typeof sleep?.start === "string" && sleep.start) ||
    (typeof record.start === "string" && record.start) ||
    (typeof record.created_at === "string" && record.created_at) ||
    new Date().toISOString();

  return startOfUtcDay(new Date(start));
}

export async function syncWhoopBodyMeasurement(userId: string) {
  const body = await whoopFetch<{ weight_kilogram?: number; height_meter?: number; max_heart_rate?: number }>(
    userId,
    "/v2/user/measurement/body",
  );

  const date = startOfUtcDay(new Date());
  await prisma.whoopDailyMetric.upsert({
    where: { userId_date: { userId, date } },
    update: {
      weightKg: body.weight_kilogram ?? null,
      rawBodyMeasurement: body as never,
    },
    create: {
      userId,
      date,
      weightKg: body.weight_kilogram ?? null,
      rawBodyMeasurement: body as never,
    },
  });

  return body;
}

export async function syncWhoopRecentDailyMetrics(userId: string, days = 180, options: { replaceWindow?: boolean } = {}) {
  const end = new Date();
  const start = addUtcDays(end, -days);
  const startDay = startOfUtcDay(start);
  const endDay = startOfUtcDay(end);
  const params = {
    start: start.toISOString(),
    end: end.toISOString(),
    limit: "25",
  };

  const [recoveries, cycles, sleeps] = await Promise.all([
    fetchWhoopCollection<Record<string, unknown>>(userId, "/v2/recovery", params),
    fetchWhoopCollection<Record<string, unknown>>(userId, "/v2/cycle", params),
    fetchWhoopCollection<Record<string, unknown>>(userId, "/v2/activity/sleep", params),
  ]);

  if (options.replaceWindow) {
    await prisma.whoopDailyMetric.updateMany({
      where: {
        userId,
        date: {
          gte: startDay,
          lte: endDay,
        },
      },
      data: {
        recoveryScore: null,
        hrvMs: null,
        restingHeartRate: null,
        strain: null,
        sleepPerformance: null,
        sleepSeconds: null,
        rawRecovery: Prisma.DbNull,
        rawCycle: Prisma.DbNull,
        rawSleep: Prisma.DbNull,
      },
    });
  }

  for (const record of recoveries) {
    const date = recordDate(record);

    await prisma.whoopDailyMetric.upsert({
      where: { userId_date: { userId, date } },
      update: {
        recoveryScore: scoreNumber(record, "recovery_score"),
        hrvMs: scoreNumber(record, "hrv_rmssd_milli"),
        restingHeartRate: scoreNumber(record, "resting_heart_rate"),
        rawRecovery: record as never,
      },
      create: {
        userId,
        date,
        recoveryScore: scoreNumber(record, "recovery_score"),
        hrvMs: scoreNumber(record, "hrv_rmssd_milli"),
        restingHeartRate: scoreNumber(record, "resting_heart_rate"),
        rawRecovery: record as never,
      },
    });
  }

  for (const record of cycles) {
    const date = recordDate(record);

    await prisma.whoopDailyMetric.upsert({
      where: { userId_date: { userId, date } },
      update: {
        strain: scoreNumber(record, "strain"),
        rawCycle: record as never,
      },
      create: {
        userId,
        date,
        strain: scoreNumber(record, "strain"),
        rawCycle: record as never,
      },
    });
  }

  for (const record of sleeps) {
    const date = recordDate(record);
    const sleepNeeded = scoreNumber(record, "sleep_needed_baseline_milli");
    const sleepPerformance = scoreNumber(record, "sleep_performance_percentage");
    const sleepEfficiency = scoreNumber(record, "sleep_efficiency_percentage");
    const sleepSeconds =
      sleepNeeded == null
        ? null
        : Math.round((sleepNeeded * ((sleepPerformance ?? sleepEfficiency ?? 0) / 100)) / 1000);

    await prisma.whoopDailyMetric.upsert({
      where: { userId_date: { userId, date } },
      update: {
        sleepPerformance: sleepPerformance ?? sleepEfficiency,
        sleepSeconds,
        rawSleep: record as never,
      },
      create: {
        userId,
        date,
        sleepPerformance: sleepPerformance ?? sleepEfficiency,
        sleepSeconds,
        rawSleep: record as never,
      },
    });
  }

  return {
    recoveries: recoveries.length,
    cycles: cycles.length,
    sleeps: sleeps.length,
  };
}

export function verifyWhoopWebhookSignature(timestamp: string | null, body: string, signature: string | null) {
  const secret = process.env.WHOOP_CLIENT_SECRET;
  if (!secret || !timestamp || !signature) {
    return false;
  }

  const calculated = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}${body}`)
    .digest("base64");

  return timingSafeEqualText(calculated, signature);
}
