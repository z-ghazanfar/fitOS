import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireActionSecret, requireApiUser } from "@/lib/auth/api";
import { prisma } from "@/lib/prisma";
import { recomputeDailyNutrition } from "@/lib/nutrition";
import { parseActionDate } from "@/lib/nutrition-action";

const updateSchema = z.object({
  mealText: z.string().min(1).optional(),
  loggedAt: z.string().optional(),
  calories: z.number().int().nonnegative().optional(),
  proteinG: z.number().nonnegative().optional(),
  carbsG: z.number().nonnegative().nullable().optional(),
  fatG: z.number().nonnegative().nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  notes: z.string().nullable().optional(),
});

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const unauthorized = requireActionSecret(request);
  if (unauthorized) return unauthorized;

  const parsed = updateSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const user = await requireApiUser();
  const { id } = await params;
  const existing = await prisma.nutritionLog.findFirst({ where: { id, userId: user.id } });
  if (!existing) {
    return NextResponse.json({ error: "Nutrition log not found." }, { status: 404 });
  }

  const updated = await prisma.nutritionLog.update({
    where: { id },
    data: {
      ...parsed.data,
      loggedAt: parsed.data.loggedAt ? parseActionDate(parsed.data.loggedAt) : undefined,
    },
  });

  await recomputeDailyNutrition(user.id, existing.loggedAt);
  const daily = await recomputeDailyNutrition(user.id, updated.loggedAt);

  return NextResponse.json({ ok: true, log: updated, daily });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const unauthorized = requireActionSecret(request);
  if (unauthorized) return unauthorized;

  const user = await requireApiUser();
  const { id } = await params;
  const existing = await prisma.nutritionLog.findFirst({ where: { id, userId: user.id } });
  if (!existing) {
    return NextResponse.json({ error: "Nutrition log not found." }, { status: 404 });
  }

  await prisma.nutritionLog.delete({ where: { id } });
  const daily = await recomputeDailyNutrition(user.id, existing.loggedAt);

  return NextResponse.json({ ok: true, deletedId: id, daily });
}
