import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { recomputeDailyNutrition } from "@/lib/nutrition";
import { yyyyMmDd } from "@/lib/dates";

async function addManualLog(formData: FormData) {
  "use server";
  const user = await requireUser();
  const loggedAt = new Date(String(formData.get("loggedAt")));
  const log = await prisma.nutritionLog.create({
    data: {
      userId: user.id,
      loggedAt,
      mealText: String(formData.get("mealText") ?? ""),
      calories: Number(formData.get("calories") ?? 0),
      proteinG: Number(formData.get("proteinG") ?? 0),
      carbsG: Number(formData.get("carbsG") || 0),
      fatG: Number(formData.get("fatG") || 0),
      notes: String(formData.get("notes") ?? ""),
      source: "manual",
    },
  });
  await recomputeDailyNutrition(user.id, log.loggedAt);
  redirect("/nutrition");
}

async function updateLog(formData: FormData) {
  "use server";
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const existing = await prisma.nutritionLog.findFirst({ where: { id, userId: user.id } });
  if (!existing) redirect("/nutrition");

  const updated = await prisma.nutritionLog.update({
    where: { id },
    data: {
      mealText: String(formData.get("mealText") ?? ""),
      calories: Number(formData.get("calories") ?? 0),
      proteinG: Number(formData.get("proteinG") ?? 0),
      carbsG: Number(formData.get("carbsG") || 0),
      fatG: Number(formData.get("fatG") || 0),
      notes: String(formData.get("notes") ?? ""),
    },
  });
  await recomputeDailyNutrition(user.id, existing.loggedAt);
  await recomputeDailyNutrition(user.id, updated.loggedAt);
  redirect("/nutrition");
}

async function deleteLog(formData: FormData) {
  "use server";
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const existing = await prisma.nutritionLog.findFirst({ where: { id, userId: user.id } });
  if (!existing) redirect("/nutrition");

  await prisma.nutritionLog.delete({ where: { id } });
  await recomputeDailyNutrition(user.id, existing.loggedAt);
  redirect("/nutrition");
}

export default async function NutritionPage() {
  const user = await requireUser();
  const logs = await prisma.nutritionLog.findMany({
    where: { userId: user.id },
    orderBy: { loggedAt: "desc" },
    take: 25,
  });

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <h1>Nutrition</h1>
          <p>Review GPT Action entries and correct calorie or macro estimates.</p>
        </div>
        <Link className="button secondary" href="/">
          Dashboard
        </Link>
      </header>

      <section className="grid">
        <form className="panel span-12 form-stack" action={addManualLog}>
          <div className="section-title">
            <h2>Add manual log</h2>
          </div>
          <div className="settings-grid">
            <label>
              Logged at
              <input name="loggedAt" type="datetime-local" required />
            </label>
            <label>
              Meal
              <input name="mealText" required placeholder="Chicken bowl, smoothie, etc." />
            </label>
            <label>
              Calories
              <input name="calories" type="number" min="0" required />
            </label>
            <label>
              Protein
              <input name="proteinG" type="number" min="0" step="0.1" required />
            </label>
            <label>
              Carbs
              <input name="carbsG" type="number" min="0" step="0.1" />
            </label>
            <label>
              Fat
              <input name="fatG" type="number" min="0" step="0.1" />
            </label>
          </div>
          <label>
            Notes
            <input name="notes" />
          </label>
          <button type="submit">Add log</button>
        </form>

        <div className="panel span-12">
          <div className="section-title">
            <h2>Recent logs</h2>
            <span>{logs.length} entries</span>
          </div>
          {logs.map((log) => (
            <form key={log.id} className="trend-row" action={updateLog}>
              <input type="hidden" name="id" value={log.id} />
              <span>{yyyyMmDd(log.loggedAt)}</span>
              <input name="mealText" defaultValue={log.mealText} />
              <input name="calories" type="number" min="0" defaultValue={log.calories} aria-label="Calories" />
              <input name="proteinG" type="number" min="0" step="0.1" defaultValue={log.proteinG} aria-label="Protein" />
              <input name="carbsG" type="hidden" defaultValue={log.carbsG ?? 0} />
              <input name="fatG" type="hidden" defaultValue={log.fatG ?? 0} />
              <input name="notes" type="hidden" defaultValue={log.notes ?? ""} />
              <button className="secondary" type="submit">
                Save
              </button>
              <button className="warning" formAction={deleteLog} type="submit">
                Delete
              </button>
            </form>
          ))}
          {!logs.length ? <p className="muted">No nutrition logs yet.</p> : null}
        </div>
      </section>
    </main>
  );
}
