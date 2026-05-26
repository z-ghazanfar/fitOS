export function parseActionDate(value?: string) {
  if (!value) {
    return new Date();
  }

  const trimmed = value.trim();
  if (/^(today|now)$/i.test(trimmed)) {
    return new Date();
  }
  if (/^yesterday$/i.test(trimmed)) {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return date;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T12:00:00-04:00`);
  }

  const withTimezone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)
    ? `${trimmed}${trimmed.length === 16 ? ":00" : ""}-04:00`
    : trimmed;
  const parsed = new Date(withTimezone);

  return Number.isNaN(+parsed) ? new Date() : parsed;
}
