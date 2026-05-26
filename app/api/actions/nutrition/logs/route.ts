import { NextRequest, NextResponse } from "next/server";
import { requireActionSecret, requireApiUser } from "@/lib/auth/api";
import { prisma } from "@/lib/prisma";
import { addUtcDays, startOfUtcDay } from "@/lib/dates";
import { parseActionDate } from "@/lib/nutrition-action";

export async function GET(request: NextRequest) {
  const unauthorized = requireActionSecret(request);
  if (unauthorized) return unauthorized;

  const user = await requireApiUser();
  const searchParams = request.nextUrl.searchParams;
  const dateParam = searchParams.get("date");
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 20), 1), 50);

  const where = dateParam
    ? {
        userId: user.id,
        loggedAt: {
          gte: startOfUtcDay(parseActionDate(dateParam)),
          lt: addUtcDays(startOfUtcDay(parseActionDate(dateParam)), 1),
        },
      }
    : { userId: user.id };

  const logs = await prisma.nutritionLog.findMany({
    where,
    orderBy: { loggedAt: "desc" },
    take: limit,
  });

  return NextResponse.json({ ok: true, logs });
}
