import { CoachPrimaryGoal, CoachProfileUpdatedBy } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCoachProfileWithRevisions, updateCoachProfile } from "@/lib/ai/coach-profile";
import { requireOAuthActionUser } from "@/lib/auth/oauth";

const updateSchema = z.object({
  primaryGoal: z.nativeEnum(CoachPrimaryGoal).optional(),
  goalDescription: z.string().max(2000).optional(),
  currentPhase: z.string().max(200).optional(),
  priority: z.string().max(2000).optional(),
  coachNotes: z.string().max(5000).optional(),
  changeReason: z.string().min(1).max(1000),
});

export async function GET(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["coach:read"]);
  if (auth.response) return auth.response;

  const result = await getCoachProfileWithRevisions(auth.user.id);
  return NextResponse.json({ ok: true, ...result });
}

export async function PUT(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["coach:write"]);
  if (auth.response) return auth.response;

  const parsed = updateSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { changeReason, ...updates } = parsed.data;
  const profile = await updateCoachProfile(auth.user.id, updates, {
    changeReason,
    updatedBy: CoachProfileUpdatedBy.ai_action,
  });

  return NextResponse.json({ ok: true, profile });
}
