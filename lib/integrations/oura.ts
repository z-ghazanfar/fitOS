import { IntegrationProvider, Prisma } from "@prisma/client";
import { addUtcDays, startOfUtcDay, yyyyMmDd } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";

const apiBase = "https://api.ouraring.com";
const tokenUrl = "https://api.ouraring.com/oauth/token";
const authUrl = "https://cloud.ouraring.com/oauth/authorize";
const scopes = "daily personal";

type OuraTokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
};

type OuraCollection<T extends Record<string, unknown>> = {
  data?: T[];
  next_token?: string | null;
};

type OuraPersonalInfo = {
  id?: string;
  email?: string | null;
  age?: number | null;
  weight?: number | null;
  height?: number | null;
};

function ouraConfig() {
  const clientId = process.env.OURA_CLIENT_ID;
  const clientSecret = process.env.OURA_CLIENT_SECRET;
  const redirectUri = process.env.OURA_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("OURA_CLIENT_ID, OURA_CLIENT_SECRET, and OURA_REDIRECT_URI are required.");
  }

  return { clientId, clientSecret, redirectUri };
}

export function createOuraAuthorizationUrl(state: string) {
  const { clientId, redirectUri } = ouraConfig();
  const url = new URL(authUrl);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes);
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeOuraCode(userId: string, code: string) {
  const { clientId, clientSecret, redirectUri } = ouraConfig();
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!response.ok) {
    throw new Error(`Oura token exchange failed: ${response.status} ${await response.text()}`);
  }

  const token = (await response.json()) as OuraTokenResponse;
  await saveOuraToken(userId, token);
  await syncOuraAccountIdentity(userId).catch((error) => {
    console.error("[oura] Failed to store Oura account identity", {
      userId,
      message: error instanceof Error ? error.message : "Unknown error",
    });
  });
}

async function saveOuraToken(userId: string, token: OuraTokenResponse) {
  const expiresAt = token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null;
  const existing = await prisma.integrationToken.findUnique({
    where: { userId_provider: { userId, provider: IntegrationProvider.OURA } },
  });

  return prisma.integrationToken.upsert({
    where: { userId_provider: { userId, provider: IntegrationProvider.OURA } },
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
      provider: IntegrationProvider.OURA,
      accessTokenEncrypted: encryptSecret(token.access_token),
      refreshTokenEncrypted: token.refresh_token ? encryptSecret(token.refresh_token) : null,
      scope: token.scope ?? scopes,
      expiresAt,
    },
  });
}

export async function syncOuraAccountIdentity(userId: string) {
  const profile = await ouraFetch<OuraPersonalInfo>(userId, "/v2/usercollection/personal_info");
  if (!profile.id) {
    return profile;
  }

  await prisma.integrationToken.update({
    where: { userId_provider: { userId, provider: IntegrationProvider.OURA } },
    data: {
      externalAccountId: profile.id,
      metadata: {
        ...(profile.email ? { email: profile.email } : {}),
        ...(profile.age != null ? { age: profile.age } : {}),
        ...(profile.height != null ? { height: profile.height } : {}),
        ...(profile.weight != null ? { weight: profile.weight } : {}),
      } as never,
    },
  });

  return profile;
}

async function getAccessToken(userId: string) {
  const token = await prisma.integrationToken.findUnique({
    where: { userId_provider: { userId, provider: IntegrationProvider.OURA } },
  });

  if (!token?.accessTokenEncrypted) {
    throw new Error("Oura is not connected.");
  }

  if (!token.expiresAt || token.expiresAt.getTime() > Date.now() + 60_000) {
    return decryptSecret(token.accessTokenEncrypted);
  }

  if (!token.refreshTokenEncrypted) {
    throw new Error("Oura authorization expired. Reconnect Oura in Settings.");
  }

  const { clientId, clientSecret } = ouraConfig();
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: decryptSecret(token.refreshTokenEncrypted),
    }),
  });

  if (!response.ok) {
    throw new Error(`Oura refresh failed: ${response.status} ${await response.text()}`);
  }

  const refreshed = (await response.json()) as OuraTokenResponse;
  await saveOuraToken(userId, refreshed);
  return refreshed.access_token;
}

async function ouraFetch<T>(userId: string, path: string): Promise<T> {
  const accessToken = await getAccessToken(userId);
  const response = await fetch(`${apiBase}${path}`, {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Oura request failed: ${response.status} ${await response.text()}`);
  }

  return response.json() as Promise<T>;
}

async function fetchOuraCollection<T extends Record<string, unknown>>(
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
      url.searchParams.set("next_token", nextToken);
    }

    const accessToken = await getAccessToken(userId);
    const response = await fetch(url.toString(), {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`Oura request failed: ${response.status} ${await response.text()}`);
    }

    const page = (await response.json()) as OuraCollection<T>;
    records.push(...(page.data ?? []));
    nextToken = page.next_token || undefined;
  } while (nextToken);

  return records;
}

function numberField(record: Record<string, unknown> | undefined, key: string) {
  const value = record?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function intField(record: Record<string, unknown> | undefined, key: string) {
  const value = numberField(record, key);
  return value == null ? null : Math.round(value);
}

function dayKey(record: Record<string, unknown>) {
  return typeof record.day === "string" ? record.day : null;
}

function pickMainSleep(sleeps: Record<string, unknown>[]) {
  return [...sleeps].sort((a, b) => {
    const aIsLong = a.type === "long_sleep" ? 1 : 0;
    const bIsLong = b.type === "long_sleep" ? 1 : 0;
    return bIsLong - aIsLong || (numberField(b, "total_sleep_duration") ?? 0) - (numberField(a, "total_sleep_duration") ?? 0);
  })[0];
}

export async function syncOuraRecentDailyMetrics(userId: string, days = 180) {
  const end = startOfUtcDay(new Date());
  const start = addUtcDays(end, -days);
  const params = {
    start_date: yyyyMmDd(start),
    end_date: yyyyMmDd(end),
  };

  const [readiness, dailySleeps, dailyActivities, sleeps] = await Promise.all([
    fetchOuraCollection<Record<string, unknown>>(userId, "/v2/usercollection/daily_readiness", params),
    fetchOuraCollection<Record<string, unknown>>(userId, "/v2/usercollection/daily_sleep", params),
    fetchOuraCollection<Record<string, unknown>>(userId, "/v2/usercollection/daily_activity", params),
    fetchOuraCollection<Record<string, unknown>>(userId, "/v2/usercollection/sleep", params),
  ]);

  const recordsByDay = new Map<string, {
    readiness?: Record<string, unknown>;
    dailySleep?: Record<string, unknown>;
    dailyActivity?: Record<string, unknown>;
    sleeps: Record<string, unknown>[];
  }>();

  function ensure(date: string) {
    const current = recordsByDay.get(date) ?? { sleeps: [] };
    recordsByDay.set(date, current);
    return current;
  }

  for (const record of readiness) {
    const date = dayKey(record);
    if (date) ensure(date).readiness = record;
  }
  for (const record of dailySleeps) {
    const date = dayKey(record);
    if (date) ensure(date).dailySleep = record;
  }
  for (const record of dailyActivities) {
    const date = dayKey(record);
    if (date) ensure(date).dailyActivity = record;
  }
  for (const record of sleeps) {
    const date = dayKey(record);
    if (date) ensure(date).sleeps.push(record);
  }

  for (const [dateKey, records] of recordsByDay) {
    const date = startOfUtcDay(dateKey);
    const mainSleep = pickMainSleep(records.sleeps);
    const data = {
      readinessScore: numberField(records.readiness, "score"),
      sleepScore: numberField(records.dailySleep, "score"),
      sleepSeconds: intField(mainSleep, "total_sleep_duration"),
      hrvMs: numberField(mainSleep, "average_hrv"),
      restingHeartRate: intField(mainSleep, "lowest_heart_rate"),
      activityScore: numberField(records.dailyActivity, "score"),
      steps: intField(records.dailyActivity, "steps"),
      activeCalories: intField(records.dailyActivity, "active_calories"),
      rawReadiness: (records.readiness ?? Prisma.DbNull) as never,
      rawDailySleep: (records.dailySleep ?? Prisma.DbNull) as never,
      rawSleep: (mainSleep ?? Prisma.DbNull) as never,
      rawDailyActivity: (records.dailyActivity ?? Prisma.DbNull) as never,
    };

    await prisma.ouraDailyMetric.upsert({
      where: { userId_date: { userId, date } },
      update: data,
      create: {
        userId,
        date,
        ...data,
      },
    });
  }

  return {
    readiness: readiness.length,
    dailySleeps: dailySleeps.length,
    dailyActivities: dailyActivities.length,
    sleeps: sleeps.length,
    days: recordsByDay.size,
  };
}
