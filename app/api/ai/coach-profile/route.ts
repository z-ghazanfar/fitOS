import { CoachPrimaryGoal, CoachProfileUpdatedBy } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCoachProfileWithRevisions, updateCoachProfile } from "@/lib/ai/coach-profile";
import { requireAiActionSecret, requireApiUser } from "@/lib/auth/api";

const updateSchema = z.object({
  primaryGoal: z.nativeEnum(CoachPrimaryGoal).optional(),
  goalDescription: z.string().max(2000).optional(),
  currentPhase: z.string().max(200).optional(),
  priority: z.string().max(2000).optional(),
  coachNotes: z.string().max(5000).optional(),
  changeReason: z.string().min(1).max(1000),
});

export async function GET(request: NextRequest) {
  const unauthorized = requireAiActionSecret(request);
  if (unauthorized) return unauthorized;

  const user = await requireApiUser();
  const result = await getCoachProfileWithRevisions(user.id);
  return NextResponse.json({ ok: true, ...result });
}

export async function PUT(request: NextRequest) {
  const unauthorized = requireAiActionSecret(request);
  if (unauthorized) return unauthorized;

  const parsed = updateSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const user = await requireApiUser();
  const { changeReason, ...updates } = parsed.data;
  const profile = await updateCoachProfile(user.id, updates, {
    changeReason,
    updatedBy: CoachProfileUpdatedBy.ai_action,
  });

  return NextResponse.json({ ok: true, profile });
}
