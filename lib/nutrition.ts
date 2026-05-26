import { prisma } from "@/lib/prisma";
import { startOfUtcDay } from "@/lib/dates";

export async function recomputeDailyNutrition(userId: string, inputDate: Date) {
  const date = startOfUtcDay(inputDate);
  const nextDate = new Date(date);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);

  const logs = await prisma.nutritionLog.findMany({
    where: {
      userId,
      loggedAt: {
        gte: date,
        lt: nextDate,
      },
    },
  });

  const totals = logs.reduce(
    (acc, log) => ({
      calories: acc.calories + log.calories,
      proteinG: acc.proteinG + log.proteinG,
      carbsG: acc.carbsG + (log.carbsG ?? 0),
      fatG: acc.fatG + (log.fatG ?? 0),
    }),
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  );

  return prisma.dailyNutrition.upsert({
    where: { userId_date: { userId, date } },
    update: {
      calories: totals.calories,
      proteinG: totals.proteinG,
      carbsG: totals.carbsG,
      fatG: totals.fatG,
      logCount: logs.length,
    },
    create: {
      userId,
      date,
      calories: totals.calories,
      proteinG: totals.proteinG,
      carbsG: totals.carbsG,
      fatG: totals.fatG,
      logCount: logs.length,
    },
  });
}
