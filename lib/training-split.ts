export const weeklySplit = [
  { day: 1, name: "Push 1" },
  { day: 2, name: "Pull 1" },
  { day: 3, name: "Arms" },
  { day: 4, name: "Legs" },
  { day: 5, name: "Rest" },
  { day: 6, name: "Push 2" },
  { day: 0, name: "Pull 2" },
] as const;

export type SplitName = (typeof weeklySplit)[number]["name"];

const splitNames = weeklySplit.map((item) => item.name);

function weekdayInTimeZone(date: Date, timeZone = "America/New_York") {
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(date);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekday);
}

export function scheduledSplitForDate(date: Date, timeZone = "America/New_York"): SplitName {
  const day = weekdayInTimeZone(date, timeZone);
  return weeklySplit.find((item) => item.day === day)?.name ?? "Push 1";
}

export function nextTrainingSplitForDate(date: Date, timeZone = "America/New_York"): SplitName {
  const current = scheduledSplitForDate(date, timeZone);
  if (current !== "Rest") return current;

  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + 1);
  return scheduledSplitForDate(next, timeZone);
}

export function splitFromWorkoutTitle(title?: string | null): SplitName | null {
  const normalized = title?.toLowerCase() ?? "";
  return splitNames.find((day) => normalized.includes(day.toLowerCase())) ?? null;
}

export function nextTrainingSplitAfterWorkoutTitle(title?: string | null, fallbackDate = new Date()): SplitName {
  const lastSplit = splitFromWorkoutTitle(title);
  if (!lastSplit) return nextTrainingSplitForDate(fallbackDate);

  const startIndex = splitNames.findIndex((item) => item === lastSplit);
  for (let offset = 1; offset <= splitNames.length; offset += 1) {
    const next = splitNames[(startIndex + offset) % splitNames.length];
    if (next !== "Rest") return next;
  }

  return nextTrainingSplitForDate(fallbackDate);
}

export function splitOrderIndex(split: string) {
  const index = splitNames.findIndex((item) => item.toLowerCase() === split.toLowerCase());
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}
