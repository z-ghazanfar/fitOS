import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRequestUser } from "@/lib/auth/api";
import { prisma } from "@/lib/prisma";
import { recomputeDailyNutrition } from "@/lib/nutrition";

const patchSchema = z.object({
  mealText: z.string().min(1).optional(),
  loggedAt: z.string().datetime().optional(),
  calories: z.number().int().nonnegative().optional(),
  proteinG: z.number().nonnegative().optional(),
  carbsG: z.number().nonnegative().nullable().optional(),
  fatG: z.number().nonnegative().nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  notes: z.string().nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireRequestUser();
  if (auth.response) return auth.response;
  const user = auth.user;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await prisma.nutritionLog.findFirst({ where: { id, userId: user.id } });
  if (!existing) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const updated = await prisma.nutritionLog.update({
    where: { id },
    data: {
      ...parsed.data,
      loggedAt: parsed.data.loggedAt ? new Date(parsed.data.loggedAt) : undefined,
    },
  });

  await recomputeDailyNutrition(user.id, existing.loggedAt);
  await recomputeDailyNutrition(user.id, updated.loggedAt);

  return NextResponse.json({ ok: true, log: updated });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireRequestUser();
  if (auth.response) return auth.response;
  const user = auth.user;
  const { id } = await params;
  const existing = await prisma.nutritionLog.findFirst({ where: { id, userId: user.id } });
  if (!existing) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  await prisma.nutritionLog.delete({ where: { id } });
  await recomputeDailyNutrition(user.id, existing.loggedAt);

  return NextResponse.json({ ok: true });
}
