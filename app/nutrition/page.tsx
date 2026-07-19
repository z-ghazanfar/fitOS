import { AppFrame } from "@/app/components/app-frame";
import { NutritionDensityChart } from "@/app/components/interactive-chart";
import { CommandHeader, MacroBar, MetricRing, Panel, StatusPill } from "@/app/components/ui-primitives";
import { requireOnboardedUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { addUtcDays, displayDate, kgToLb, yyyyMmDd } from "@/lib/dates";
import { nutritionDateFromKey, nutritionDateKey } from "@/lib/nutrition";

function formatMacro(value?: number | null) {
  return `${Math.round(value ?? 0)}g`;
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
  const user = await requireOnboardedUser();
  const params = await searchParams;
  const today = nutritionDateFromKey(nutritionDateKey(new Date()));
  const trendStart = addUtcDays(today, -90);
  const latestWeight = await prisma.bodyWeightLog.findFirst({
    where: { userId: user.id, source: { not: "whoop_body_measurement" } },
    orderBy: { measuredAt: "desc" },
  });
  const proteinGoal = latestWeight?.weightKg
    ? (user.proteinGoalG ?? Math.round(kgToLb(latestWeight.weightKg) * user.proteinGoalPerLb))
    : user.bodyWeightLb
      ? (user.proteinGoalG ?? Math.round(user.bodyWeightLb * user.proteinGoalPerLb))
      : 0;

  const [dailyNutrition] = await Promise.all([
    prisma.dailyNutrition.findMany({
      where: { userId: user.id, date: { gte: trendStart } },
      orderBy: { date: "asc" },
    }),
  ]);

  const nutritionByDate = new Map(dailyNutrition.map((day) => [yyyyMmDd(day.date), day]));
  const todayNutrition = nutritionByDate.get(yyyyMmDd(today));
  const chartPoints = Array.from({ length: 91 }, (_, index) => {
    const date = addUtcDays(trendStart, index);
    const record = nutritionByDate.get(yyyyMmDd(date));
    return {
      label: yyyyMmDd(date),
      detail: record
        ? `${displayDate(date, { includeYear: true })}: ${record.calories.toLocaleString()} kcal, ${Math.round(record.proteinG)}g protein, ${Math.round(record.carbsG)}g carbs, ${Math.round(record.fatG)}g fat`
        : undefined,
      values: {
        calories: record?.calories ?? null,
        protein: record?.proteinG ?? null,
      },
    };
  });
  const calories = todayNutrition?.calories ?? 0;
  const protein = todayNutrition?.proteinG ?? 0;
  const recentDailyNutrition = [...dailyNutrition].filter((day) => day.calories > 0 || day.proteinG > 0).reverse().slice(0, 14);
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
        <a className="button secondary" href="/settings#nutrition-targets">
          <span className="material-symbols-outlined" aria-hidden="true">tune</span>
          Edit Targets
        </a>
        <a className="button secondary" href="/settings#nutrition-import">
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
            <MacroBar label="Carbs" value={todayNutrition?.carbsG ?? 0} goal={Math.max(user.carbsGoalG, 1)} tone="primary" />
            <MacroBar label="Fats" value={todayNutrition?.fatG ?? 0} goal={Math.max(user.fatGoalG, 1)} tone="tertiary" />
          </div>
        </div>

        <div className="ai-card">
          <strong>Command AI</strong>
          <p>{commandInsight}</p>
        </div>
      </section>

      <section className="content-grid" style={{ marginTop: 18 }}>
        <Panel className="wide" title="Caloric & Protein Stability" eyebrow="Nutrition Performance Trend">
          <NutritionDensityChart
            points={chartPoints}
            calorieGoal={user.calorieGoal}
            proteinGoal={proteinGoal || undefined}
            title="Caloric and protein stability"
            showRangeToggle
            excludeCurrentDayFromSummary
          />
        </Panel>

        <Panel className="wide" title="Daily Totals" meta={<StatusPill>30D</StatusPill>}>
          <div className="table-list">
            <div className="history-row">
              <span>Date</span>
              <strong>Calories</strong>
              <span>Protein</span>
              <span>Carbs</span>
              <span>Fat</span>
              <span>Delta</span>
            </div>
            {recentDailyNutrition.map((day) => {
              const delta = ((day.calories - user.calorieGoal) / user.calorieGoal) * 100;
              return (
                <div className="history-row" key={day.id}>
                  <span>{displayDate(day.date, { includeYear: true })}</span>
                  <strong>{day.calories.toLocaleString()} kcal</strong>
                  <span className="secondary-text">{formatMacro(day.proteinG)}</span>
                  <span className="primary-text">{formatMacro(day.carbsG)}</span>
                  <span className="tertiary-text">{formatMacro(day.fatG)}</span>
                  <span className={deltaTone(delta)}>{delta > 0 ? "+" : ""}{delta.toFixed(1)}%</span>
                </div>
              );
            })}
            {!recentDailyNutrition.length ? <p className="muted">No daily nutrition totals yet.</p> : null}
          </div>
        </Panel>
      </section>
    </AppFrame>
  );
}
