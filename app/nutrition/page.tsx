import type { CSSProperties } from "react";
import { AppFrame } from "@/app/components/app-frame";
import { InteractiveChart } from "@/app/components/interactive-chart";
import { CommandHeader, EmptyState, MacroBar, MetricRing, Panel, StatusPill } from "@/app/components/ui-primitives";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, kgToLb, startOfUtcDay, yyyyMmDd } from "@/lib/dates";

function formatMacro(value?: number | null) {
  return `${Math.round(value ?? 0)}g`;
}

function chartHeight(value: number | null | undefined, goal: number) {
  if (!value || !goal) return 12;
  return Math.min(Math.max((value / goal) * 100, 10), 96);
}

function deltaTone(value: number) {
  if (Math.abs(value) <= 5) return "secondary-text";
  return value > 0 ? "danger-text" : "tertiary-text";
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
  const calories = todayNutrition?.calories ?? 0;
  const protein = todayNutrition?.proteinG ?? 0;
  const calorieRemaining = Math.max(user.calorieGoal - calories, 0);
  const proteinRemaining = Math.max(proteinGoal - protein, 0);
  const commandInsight =
    proteinGoal && proteinRemaining > 0
      ? `You are ${Math.round(proteinRemaining)}g short on protein. Prioritize lean protein in the next meal to protect recovery.`
      : calorieRemaining > 0
        ? `You have ${calorieRemaining.toLocaleString()} kcal left. Keep the next meal aligned with the training plan.`
        : "Daily fueling target is covered. Keep late calories intentional and preserve sleep quality.";

  return (
    <AppFrame active="nutrition">
      <CommandHeader eyebrow="Nutrition Command" title="Physiology Fueling">
        <a className="button secondary" href="/settings">
          <span className="material-symbols-outlined" aria-hidden="true">upload_file</span>
          Import Nutrition CSV
        </a>
      </CommandHeader>

      {params.notice ? <div className="toast success" role="status" aria-live="polite">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast" role="alert">{params.error}</div> : null}

      <section className="nutrition-hero-grid">
        <div className="glass-card energy-card">
          <div>
            <p className="eyebrow">Daily Energy Budget</p>
            <strong>{calories.toLocaleString()}</strong>
            <small>/ {user.calorieGoal.toLocaleString()} kcal</small>
            <p className="remaining-line">
              <span className="material-symbols-outlined" aria-hidden="true">bolt</span>
              {calorieRemaining.toLocaleString()} kcal remaining
            </p>
          </div>
          <MetricRing label="Calories" value={`${Math.round((calories / user.calorieGoal) * 100) || 0}%`} progress={(calories / user.calorieGoal) * 100} accent="primary" />
        </div>

        <div className="glass-card" style={{ padding: 24 }}>
          <div className="macro-stack">
            <MacroBar label="Protein" value={protein} goal={proteinGoal || 1} tone="secondary" />
            <MacroBar label="Carbs" value={todayNutrition?.carbsG ?? 0} goal={Math.max(Math.round(user.calorieGoal * 0.48 / 4), 1)} tone="primary" />
            <MacroBar label="Fats" value={todayNutrition?.fatG ?? 0} goal={Math.max(Math.round(user.calorieGoal * 0.24 / 9), 1)} tone="tertiary" />
          </div>
        </div>

        <div className="ai-card">
          <strong>Command AI</strong>
          <p>{commandInsight}</p>
        </div>
      </section>

      <section className="content-grid" style={{ marginTop: 18 }}>
        <Panel className="wide" title="Caloric & Protein Stability" eyebrow="30-Day Performance Trend">
          <div className="mini-chart-bars" aria-label="30 day nutrition trend">
            {chartPoints.slice(-14).map((point, index) => (
              <span
                className={index === 13 ? "active" : ""}
                key={point.label}
                style={
                  {
                    height: `${chartHeight(point.values.calories, user.calorieGoal)}%`,
                    "--protein-height": `${chartHeight(point.values.protein, proteinGoal || 1)}%`,
                  } as CSSProperties
                }
              />
            ))}
          </div>
          <InteractiveChart
            title="Calories and protein"
            points={chartPoints}
            series={[
              { key: "calories", label: "Calories", color: "#b4c5ff", unit: "kcal", goal: user.calorieGoal },
              { key: "protein", label: "Protein", color: "#4edea3", unit: "g", goal: proteinGoal || undefined },
            ]}
          />
        </Panel>

        <Panel className="span-5" title="Meal Log" meta={<StatusPill>Via GPT Action</StatusPill>}>
          <div className="meal-list">
            {todayLogs.map((log) => (
              <article className="meal-row" key={log.id}>
                <span className="meal-thumb material-symbols-outlined" aria-hidden="true">restaurant</span>
                <div>
                  <div className="compact-row">
                    <strong>{log.mealText}</strong>
                    <span>{log.loggedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
                  </div>
                  <div className="macro-strip">
                    <span className="secondary-text">P: {formatMacro(log.proteinG)}</span>
                    <span className="primary-text">C: {formatMacro(log.carbsG)}</span>
                    <span className="tertiary-text">F: {formatMacro(log.fatG)}</span>
                    <span>{log.calories} kcal</span>
                  </div>
                </div>
              </article>
            ))}
            {!todayLogs.length ? (
              <EmptyState title="No meals logged today" detail="Tell the FitOS GPT what you ate. Edits and deletes also happen through GPT." />
            ) : null}
          </div>
        </Panel>

        <Panel className="span-7" title="Historical Log" meta={<StatusPill>30D</StatusPill>}>
          <div className="table-list">
            <div className="history-row">
              <span>Date</span>
              <strong>Meal</strong>
              <span>Kcal</span>
              <span>Protein</span>
              <span>Carbs</span>
              <span>Delta</span>
            </div>
            {recentLogs.map((log) => {
              const delta = ((log.calories - user.calorieGoal) / user.calorieGoal) * 100;
              return (
                <div className="history-row" key={log.id}>
                  <span>{yyyyMmDd(log.loggedAt)}</span>
                  <strong>{log.mealText}</strong>
                  <span>{log.calories.toLocaleString()}</span>
                  <span className="secondary-text">{formatMacro(log.proteinG)}</span>
                  <span className="primary-text">{formatMacro(log.carbsG)}</span>
                  <span className={deltaTone(delta)}>{delta > 0 ? "+" : ""}{delta.toFixed(1)}%</span>
                </div>
              );
            })}
            {!recentLogs.length ? <p className="muted">No nutrition logs yet.</p> : null}
          </div>
        </Panel>
      </section>
    </AppFrame>
  );
}
