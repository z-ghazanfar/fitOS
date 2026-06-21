import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireOAuthActionUser } from "@/lib/auth/oauth";
import { getDailyNutritionTotal, parseNutritionDay, setDailyNutritionTotal } from "@/lib/nutrition";

const schema = z.object({
  date: z.string().optional(),
  calories: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbsG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
});

export async function GET(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["nutrition:read"]);
  if (auth.response) return auth.response;

  const date = parseNutritionDay(request.nextUrl.searchParams.get("date") ?? undefined);
  const daily = await getDailyNutritionTotal(auth.user.id, date);

  return NextResponse.json({ ok: true, daily });
}

export async function PUT(request: NextRequest) {
  const auth = await requireOAuthActionUser(request, ["nutrition:write"]);
  if (auth.response) return auth.response;

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const date = parseNutritionDay(parsed.data.date);
  const daily = await setDailyNutritionTotal(auth.user.id, date, parsed.data);

  return NextResponse.json({ ok: true, daily });
}
