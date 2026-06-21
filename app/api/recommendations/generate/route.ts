import { NextResponse } from "next/server";
import { NextRequest } from "next/server";
import { validateInternalRequest } from "@/lib/auth/api";
import { generateRecommendations } from "@/lib/recommendations";
import { prisma } from "@/lib/prisma";

export async function POST(request: NextRequest) {
  const unauthorized = validateInternalRequest(request);
  if (unauthorized) return unauthorized;
  const users = await prisma.user.findMany({
    where: { disabledAt: null, hevyWorkouts: { some: {} } },
    select: { id: true, email: true },
    orderBy: { createdAt: "asc" },
  });

  const result = [];
  for (const user of users) {
    try {
      result.push({ userId: user.id, email: user.email, ...(await generateRecommendations(user.id)) });
    } catch (error) {
      result.push({ userId: user.id, email: user.email, error: error instanceof Error ? error.message : "Recommendation generation failed." });
    }
  }

  return NextResponse.json({ ok: true, result });
}
