import { AppFrame } from "@/app/components/app-frame";
import { MiniChart } from "@/app/components/mini-chart";
import { importNutritionCsvAction } from "@/app/actions";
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
      value: record?.calories ?? null,
      secondary: record?.proteinG ?? null,
    };
  });

  return (
    <AppFrame active="nutrition">
      <header className="page-hero nutrition-hero">
        <div>
          <p className="eyebrow">Nutrition</p>
          <h1>Fuel log</h1>
          <p className="hero-copy">
            Read-only nutrition data from your GPT logger, CSV imports, and daily macro aggregation.
          </p>
        </div>
        <div className="hero-metric">
          <span>Today</span>
          <strong>{todayNutrition?.calories ?? 0}</strong>
          <small>{user.calorieGoal.toLocaleString()} kcal target</small>
        </div>
      </header>

      {params.notice ? <div className="toast success">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast">{params.error}</div> : null}

      <section className="quick-grid">
        <div className="stat-tile">
          <span>Calories</span>
          <strong>{todayNutrition?.calories ?? 0}</strong>
          <small>{Math.max(user.calorieGoal - (todayNutrition?.calories ?? 0), 0)} kcal left</small>
        </div>
        <div className="stat-tile">
          <span>Protein</span>
          <strong>{formatMacro(todayNutrition?.proteinG)}</strong>
          <small>{proteinGoal ? `${Math.max(proteinGoal - (todayNutrition?.proteinG ?? 0), 0).toFixed(0)}g left` : "No target"}</small>
        </div>
        <div className="stat-tile">
          <span>Carbs</span>
          <strong>{formatMacro(todayNutrition?.carbsG)}</strong>
          <small>Logged today</small>
        </div>
        <div className="stat-tile">
          <span>Fat</span>
          <strong>{formatMacro(todayNutrition?.fatG)}</strong>
          <small>Logged today</small>
        </div>
      </section>

      <section className="content-grid">
        <div className="feature-panel wide">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Trend</p>
              <h2>Calories and protein</h2>
            </div>
            <span className="metric-chip">30 days</span>
          </div>
          <MiniChart
            points={chartPoints}
            goal={user.calorieGoal}
            secondaryGoal={proteinGoal || undefined}
            valueLabel="Calories"
            secondaryLabel="Protein"
            yLabel="kcal / grams"
            color="#ff8a3d"
            secondaryColor="#7aa7ff"
          />
        </div>

        <div className="feature-panel training-panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Today</p>
              <h2>Meals logged by GPT</h2>
            </div>
            <span className="metric-chip">{todayLogs.length} entries</span>
          </div>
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
              <div className="empty-state">
                <strong>No meals logged today</strong>
                <span>Tell the FitOS GPT what you ate. Edits and deletes also happen through GPT, not this dashboard.</span>
              </div>
            ) : null}
          </div>
        </div>

        <form className="feature-panel form-stack" action={importNutritionCsvAction}>
          <div className="panel-head">
            <div>
              <p className="eyebrow">Backfill</p>
              <h2>Import macro history</h2>
            </div>
          </div>
          <p className="muted">
            Upload a CSV with at least <code>date</code>, <code>calories</code>, and <code>protein</code>. Optional
            columns: <code>meal</code>, <code>carbs</code>, <code>fat</code>.
          </p>
          <input name="csvFile" type="file" accept=".csv,text/csv" />
          <textarea name="csv" placeholder={"date,meal,calories,protein,carbs,fat\n2026-05-20,Daily total,3000,170,350,80"} />
          <button type="submit">Import nutrition CSV</button>
        </form>

        <div className="feature-panel wide">
          <div className="panel-head">
            <div>
              <p className="eyebrow">History</p>
              <h2>Recent nutrition entries</h2>
            </div>
            <span className="metric-chip">Read only</span>
          </div>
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
        </div>
      </section>
    </AppFrame>
  );
}
