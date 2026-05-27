import { AppFrame } from "@/app/components/app-frame";
import { InteractiveChart } from "@/app/components/interactive-chart";
import { EmptyState, MetricCard, PageHeader, Panel, StatusPill } from "@/app/components/ui-primitives";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, kgToLb, startOfUtcDay, yyyyMmDd } from "@/lib/dates";

function formatMacro(value?: number | null) {
  return `${Math.round(value ?? 0)}g`;
}

export default async function NutritionPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const today = startOfUtcDay(new Date());
  const monthStart = addUtcDays(today, -29);
  const latestWeight = await prisma.bodyWeightLog.findFirst({
    where: { userId: user.id, source: { not: "whoop_body_measurement" } },
    orderBy: { measuredAt: "desc" },
  });
  const proteinGoal = latestWeight?.weightKg
    ? Math.round(kgToLb(latestWeight.weightKg) * user.proteinGoalPerLb)
    : user.bodyWeightLb
      ? Math.round(user.bodyWeightLb * user.proteinGoalPerLb)
      : 0;

  const [dailyNutrition, todayLogs, recentLogs] = await Promise.all([
    prisma.dailyNutrition.findMany({
      where: { userId: user.id, date: { gte: monthStart } },
      orderBy: { date: "asc" },
    }),
    prisma.nutritionLog.findMany({
      where: { userId: user.id, loggedAt: { gte: today, lt: addUtcDays(today, 1) } },
      orderBy: { loggedAt: "asc" },
    }),
    prisma.nutritionLog.findMany({
      where: { userId: user.id },
      orderBy: { loggedAt: "desc" },
      take: 12,
    }),
  ]);

  const nutritionByDate = new Map(dailyNutrition.map((day) => [yyyyMmDd(day.date), day]));
  const todayNutrition = nutritionByDate.get(yyyyMmDd(today));
  const chartPoints = Array.from({ length: 30 }, (_, index) => {
    const date = addUtcDays(monthStart, index);
    const record = nutritionByDate.get(yyyyMmDd(date));
    return {
      label: yyyyMmDd(date),
      values: {
        calories: record?.calories ?? null,
        protein: record?.proteinG ?? null,
      },
    };
  });

  return (
    <AppFrame active="nutrition">
      <PageHeader
        eyebrow="Nutrition"
        title="Fuel intelligence"
        description="Daily calories, protein coverage, and meal history structured around consistency and bodyweight outcomes."
        variant="nutrition"
      >
        <div className="command-metric">
          <span>Today</span>
          <strong>{todayNutrition?.calories ?? 0}</strong>
          <small>{user.calorieGoal.toLocaleString()} kcal target</small>
        </div>
      </PageHeader>

      {params.notice ? <div className="toast success">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast">{params.error}</div> : null}

      <section className="metric-grid">
        <MetricCard label="Calories" value={(todayNutrition?.calories ?? 0).toLocaleString()} helper={`${Math.max(user.calorieGoal - (todayNutrition?.calories ?? 0), 0).toLocaleString()} kcal left`} tone="orange" />
        <MetricCard label="Protein" value={formatMacro(todayNutrition?.proteinG)} helper={proteinGoal ? `${Math.max(proteinGoal - (todayNutrition?.proteinG ?? 0), 0).toFixed(0)}g left` : "No target"} tone="blue" />
        <MetricCard label="Carbs" value={formatMacro(todayNutrition?.carbsG)} helper="Logged today" />
        <MetricCard label="Fat" value={formatMacro(todayNutrition?.fatG)} helper="Logged today" />
      </section>

      <section className="content-grid">
        <Panel eyebrow="Trend" title="Calories and protein" className="wide" meta={<StatusPill>1W / 1M</StatusPill>}>
          <InteractiveChart
            title="Calories and protein"
            points={chartPoints}
            series={[
              { key: "calories", label: "Calories", color: "#ff8a3d", unit: "kcal", goal: user.calorieGoal },
              { key: "protein", label: "Protein", color: "#7aa7ff", unit: "g", goal: proteinGoal || undefined },
            ]}
          />
        </Panel>

        <Panel eyebrow="Today" title="Meals logged by GPT" className="training-panel" meta={<StatusPill>{todayLogs.length} entries</StatusPill>}>
          <div className="meal-list">
            {todayLogs.map((log) => (
              <article className="meal-row" key={log.id}>
                <div>
                  <strong>{log.mealText}</strong>
                  <span>{log.loggedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
                </div>
                <div className="macro-strip">
                  <b>{log.calories} kcal</b>
                  <span>{formatMacro(log.proteinG)} protein</span>
                  <span>{formatMacro(log.carbsG)} carbs</span>
                  <span>{formatMacro(log.fatG)} fat</span>
                </div>
              </article>
            ))}
            {!todayLogs.length ? (
              <EmptyState title="No meals logged today" detail="Tell the FitOS GPT what you ate. Edits and deletes also happen through GPT, not this dashboard." />
            ) : null}
          </div>
        </Panel>

        <Panel eyebrow="History" title="Recent nutrition entries" className="wide" meta={<StatusPill>Read only</StatusPill>}>
          <div className="table-list">
            {recentLogs.map((log) => (
              <div className="history-row" key={log.id}>
                <span>{yyyyMmDd(log.loggedAt)}</span>
                <strong>{log.mealText}</strong>
                <b>{log.calories} kcal</b>
                <span>{formatMacro(log.proteinG)} protein</span>
              </div>
            ))}
            {!recentLogs.length ? <p className="muted">No nutrition logs yet.</p> : null}
          </div>
        </Panel>
      </section>
    </AppFrame>
  );
}
