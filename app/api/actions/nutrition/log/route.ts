import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireActionSecret, requireApiUser } from "@/lib/auth/api";
import { prisma } from "@/lib/prisma";
import { recomputeDailyNutrition } from "@/lib/nutrition";
import { parseActionDate } from "@/lib/nutrition-action";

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

export async function POST(request: NextRequest) {
  const unauthorized = requireActionSecret(request);
  if (unauthorized) return unauthorized;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const user = await requireApiUser();
  const loggedAt = parseActionDate(parsed.data.loggedAt);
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
