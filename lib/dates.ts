export function startOfUtcDay(input: Date | string): Date {
  const date = typeof input === "string" ? new Date(input) : input;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function addUtcDays(input: Date, days: number): Date {
  const date = new Date(input);
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}

export function yyyyMmDd(input: Date): string {
  return input.toISOString().slice(0, 10);
}

export const appTimeZone = "America/New_York";

export function localDateKey(input: Date, timeZone = appTimeZone): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric",
  }).formatToParts(input);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function ordinalSuffix(day: number) {
  if (day >= 11 && day <= 13) return "th";
  switch (day % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

export function displayDate(input: Date | string, options: { includeYear?: boolean; timeZone?: string } = {}) {
  const date = typeof input === "string" ? new Date(`${input}T00:00:00.000Z`) : input;
  if (Number.isNaN(+date)) return typeof input === "string" ? input : "--";

  const timeZone = options.timeZone ?? "UTC";
  const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone }).format(date);
  const day = Number(new Intl.DateTimeFormat("en-US", { day: "numeric", timeZone }).format(date));
  const year = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone }).format(date);
  return `${month} ${day}${ordinalSuffix(day)}${options.includeYear ? `, ${year}` : ""}`;
}

export function displayDateTime(input: Date, options: { includeYear?: boolean; timeZone?: string } = {}) {
  if (Number.isNaN(+input)) return "--";
  const timeZone = options.timeZone ?? "America/New_York";
  const date = displayDate(input, { includeYear: options.includeYear, timeZone });
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(input);
  return `${date} at ${time}`;
}

export function kgToLb(kg: number): number {
  return kg * 2.2046226218;
}

export function lbToKg(lb: number): number {
  return lb / 2.2046226218;
}
