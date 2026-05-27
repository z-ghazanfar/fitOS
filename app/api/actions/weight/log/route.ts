import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser } from "@/lib/auth/api";
import { lbToKg } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { timingSafeEqualText } from "@/lib/security/crypto";

const weightSchema = z.union([z.number(), z.string()]).transform((value, context) => {
  const parsed = typeof value === "number" ? value : Number(value.match(/-?\d+(?:\.\d+)?/)?.[0]);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Weight must be a positive number." });
    return z.NEVER;
  }
  return parsed;
});

const entrySchema = z.object({
  measuredAt: z.union([z.string(), z.number()]),
  weight: weightSchema,
  unit: z.enum(["lb", "kg"]).default("lb"),
  source: z.string().optional(),
});

const schema = z.union([
  entrySchema,
  z.object({
    entries: z.union([entrySchema, z.array(entrySchema).min(1).max(1000)]),
  }),
]);

function requireHealthSecret(request: NextRequest) {
  const configured = process.env.APPLE_HEALTH_SYNC_SECRET;
  const provided = request.headers.get("x-health-sync-secret") ?? "";

  if (!configured || !provided || !timingSafeEqualText(provided, configured)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  return null;
}

function normalizeDate(value: string | number) {
  const date = new Date(value);
  if (Number.isNaN(+date)) {
    throw new Error(`Invalid measuredAt date: ${value}`);
  }
  return date;
}

export async function POST(request: NextRequest) {
  const unauthorized = requireHealthSecret(request);
  if (unauthorized) return unauthorized;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const user = await requireApiUser();
  const entries = "entries" in parsed.data ? parsed.data.entries : [parsed.data];
  const normalizedEntries = Array.isArray(entries) ? entries : [entries];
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
