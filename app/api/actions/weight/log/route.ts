import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth/api";
import { lbToKg } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { timingSafeEqualText } from "@/lib/security/crypto";

type WeightEntry = {
  measuredAt: string | number | Date;
  weight: number;
  unit: "lb" | "kg";
  source: string;
};

function requireHealthSecret(request: NextRequest) {
  const configured = process.env.APPLE_HEALTH_SYNC_SECRET;
  const provided = request.headers.get("x-health-sync-secret") ?? "";

  if (!configured || !provided || !timingSafeEqualText(provided, configured)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return null;
}

function normalizeDate(value: string | number | Date) {
  const date = new Date(value);
  if (Number.isNaN(+date)) {
    throw new Error(`Invalid measuredAt date: ${value}`);
  }
  return date;
}

function pickValue(input: Record<string, unknown>, keys: string[]) {
  const normalized = new Map(Object.entries(input).map(([key, value]) => [key.trim().toLowerCase(), value]));
  for (const key of keys) {
    const value = normalized.get(key.toLowerCase());
    if (value != null) return value;
  }
  return undefined;
}

function normalizeWeightEntry(value: unknown): WeightEntry | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const input = value as Record<string, unknown>;
  const measuredAt = pickValue(input, ["measuredAt", "measured_at", "date", "startDate", "start date"]);
  const rawWeight = pickValue(input, ["weight", "value", "bodyMass"]);
  const parsedWeight = typeof rawWeight === "number" ? rawWeight : Number(String(rawWeight ?? "").match(/-?\d+(?:\.\d+)?/)?.[0]);
  const rawUnit = String(pickValue(input, ["unit"]) ?? "lb").toLowerCase();
  const unit = rawUnit.includes("kg") ? "kg" : "lb";
  const source = String(pickValue(input, ["source"]) ?? "apple_health_shortcut");

  if (measuredAt == null || !Number.isFinite(parsedWeight) || parsedWeight <= 0) {
    return null;
  }

  return { measuredAt: measuredAt as string | number | Date, weight: parsedWeight, unit, source };
}

function parseStringEntries(value: string): unknown[] {
  const trimmed = value.trim();
  if (!trimmed) return [];

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line) as unknown];
        } catch {
          return [];
        }
      });
  }
}

function entryCandidates(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return parseStringEntries(value);
  return [value];
}

function normalizeEntries(payload: unknown) {
  const root = payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : null;
  const rawEntries = root && "entries" in root ? root.entries : payload;
  const candidates = entryCandidates(rawEntries);
  return candidates.map(normalizeWeightEntry).filter((entry): entry is WeightEntry => Boolean(entry));
}

export async function POST(request: NextRequest) {
  const unauthorized = requireHealthSecret(request);
  if (unauthorized) return unauthorized;

  const payload = await request.json();
  const normalizedEntries = normalizeEntries(payload);
  if (!normalizedEntries.length) {
    return NextResponse.json(
      {
        error: "No valid weight entries found.",
        expected: {
          entries: [{ measuredAt: "2026-05-26T12:17:53Z", weight: 193.4, unit: "lb", source: "apple_health_shortcut" }],
        },
        received: payload,
      },
      { status: 400 },
    );
  }

  const user = await requireApiUser();
  let imported = 0;

  for (const entry of normalizedEntries) {
    const measuredAt = normalizeDate(entry.measuredAt);
    const weightKg = entry.unit === "kg" ? entry.weight : lbToKg(entry.weight);
    const source = entry.source ?? "apple_health_shortcut";

    await prisma.bodyWeightLog.upsert({
      where: {
        userId_measuredAt_source: {
          userId: user.id,
          measuredAt,
          source,
        },
      },
      update: { weightKg },
      create: {
        userId: user.id,
        measuredAt,
        weightKg,
        source,
      },
    });
    imported += 1;
  }

  return NextResponse.json({ ok: true, imported });
}
