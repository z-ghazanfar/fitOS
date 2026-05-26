import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireActionSecret, requireApiUser } from "@/lib/auth/api";
import { prisma } from "@/lib/prisma";
import { recomputeDailyNutrition } from "@/lib/nutrition";

const schema = z.object({
  mealText: z.string().min(1),
  loggedAt: z.string().optional(),
  calories: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbsG: z.number().nonnegative().optional(),
  fatG: z.number().nonnegative().optional(),
  confidence: z.number().min(0).max(1).optional(),
  notes: z.string().optional(),
});

function parseLoggedAt(value?: string) {
  if (!value) {
    return new Date();
  }

  const trimmed = value.trim();
  if (/^(today|now)$/i.test(trimmed)) {
    return new Date();
  }
  if (/^yesterday$/i.test(trimmed)) {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return date;
  }

  const withTimezone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)
    ? `${trimmed}${trimmed.length === 16 ? ":00" : ""}-04:00`
    : trimmed;
  const parsed = new Date(withTimezone);

  return Number.isNaN(+parsed) ? new Date() : parsed;
}

export async function POST(request: NextRequest) {
  const unauthorized = requireActionSecret(request);
  if (unauthorized) return unauthorized;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const user = await requireApiUser();
  const loggedAt = parseLoggedAt(parsed.data.loggedAt);
  const log = await prisma.nutritionLog.create({
    data: {
      userId: user.id,
      loggedAt,
      mealText: parsed.data.mealText,
      calories: parsed.data.calories,
      proteinG: parsed.data.proteinG,
      carbsG: parsed.data.carbsG,
      fatG: parsed.data.fatG,
      confidence: parsed.data.confidence,
      notes: parsed.data.notes,
    },
  });
  const daily = await recomputeDailyNutrition(user.id, log.loggedAt);

  return NextResponse.json({ ok: true, log, daily });
}
