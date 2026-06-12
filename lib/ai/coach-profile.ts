import { CoachPrimaryGoal, CoachProfileUpdatedBy, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const defaultCoachProfile = {
  primaryGoal: CoachPrimaryGoal.RECOMP_LEAN_MUSCLE,
  goalDescription: "Become visibly more muscular and leaner; scale weight is secondary.",
  currentPhase: "beginner_recomp",
  priority: "Build visible muscle, improve gym performance, keep fat gain controlled, and use weight as a guardrail.",
  coachNotes: "",
} as const;

export type CoachProfileUpdateInput = {
  primaryGoal?: CoachPrimaryGoal;
  goalDescription?: string;
  currentPhase?: string;
  priority?: string;
  coachNotes?: string;
};

function snapshot(profile: {
  primaryGoal: CoachPrimaryGoal;
  goalDescription: string;
  currentPhase: string;
  priority: string;
  coachNotes: string;
  updatedBy: CoachProfileUpdatedBy;
  updatedAt: Date;
}) {
  return {
    primaryGoal: profile.primaryGoal,
    goalDescription: profile.goalDescription,
    currentPhase: profile.currentPhase,
    priority: profile.priority,
    coachNotes: profile.coachNotes,
    updatedBy: profile.updatedBy,
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export async function getOrCreateCoachProfile(userId: string) {
  return prisma.coachProfile.upsert({
    where: { userId },
    update: {},
    create: { userId, ...defaultCoachProfile },
  });
}

export async function getCoachProfileWithRevisions(userId: string) {
  const profile = await getOrCreateCoachProfile(userId);
  const revisions = await prisma.coachProfileRevision.findMany({
    where: { userId, coachProfileId: profile.id },
    orderBy: { createdAt: "desc" },
    take: 8,
  });

  return { profile, revisions };
}

export async function updateCoachProfile(
  userId: string,
  input: CoachProfileUpdateInput,
  options: { changeReason: string; updatedBy: CoachProfileUpdatedBy },
) {
  const changeReason = options.changeReason.trim();
  if (!changeReason) {
    throw new Error("Coach profile updates require a change reason.");
  }

  const current = await getOrCreateCoachProfile(userId);
  const update: Prisma.CoachProfileUpdateInput = {
    updatedBy: options.updatedBy,
  };

  if (input.primaryGoal) update.primaryGoal = input.primaryGoal;
  if (input.goalDescription != null) update.goalDescription = input.goalDescription.trim();
  if (input.currentPhase != null) update.currentPhase = input.currentPhase.trim();
  if (input.priority != null) update.priority = input.priority.trim();
  if (input.coachNotes != null) update.coachNotes = input.coachNotes.trim();

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.coachProfile.update({
      where: { id: current.id },
      data: update,
    });

    await tx.coachProfileRevision.create({
      data: {
        userId,
        coachProfileId: current.id,
        previousProfile: snapshot(current) as Prisma.InputJsonValue,
        newProfile: snapshot(next) as Prisma.InputJsonValue,
        changeReason,
        updatedBy: options.updatedBy,
      },
    });

    return next;
  });

  return updated;
}

