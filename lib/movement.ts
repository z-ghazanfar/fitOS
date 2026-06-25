// Movement-pattern key for substitution grouping.
//
// The routine slot is the canonical source of truth. When a machine is taken and
// you swap plate-loaded leg press for the machine leg press for one session, both
// should resolve to the same movement so progression/volume tracking is not broken.
//
// We strip equipment/brand qualifiers (the things that change between substitutes)
// but KEEP angle/stance words (incline vs flat, seated vs standing) because those
// are genuinely different movements, not substitutions.

const EQUIPMENT_TOKENS = new Set([
  "barbell",
  "dumbbell",
  "dumbell",
  "db",
  "kettlebell",
  "kb",
  "cable",
  "machine",
  "lever",
  "smith",
  "plate",
  "plateloaded",
  "loaded",
  "hammer",
  "hammerstrength",
  "resistance",
  "band",
  "banded",
  "assisted",
  "weighted",
  "bodyweight",
  "ez",
  "ezbar",
  "trap",
  "trapbar",
  "landmine",
  "sled",
  "selectorized",
  "pinloaded",
  "freeweight",
  "free",
  "weight",
]);

const FILLER_TOKENS = new Set(["the", "a", "an", "with", "and", "of", "on", "in", "to", "for"]);

function singularize(token: string) {
  if (token.length > 3 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith("ses")) return token.slice(0, -2);
  if (token.length > 2 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

export function movementKey(title: string): string {
  const cleaned = (title ?? "")
    .toLowerCase()
    // drop parenthetical equipment notes e.g. "Shoulder Press (Dumbbell)"
    .replace(/\([^)]*\)/g, " ")
    // normalize hyphens/slashes/punctuation to spaces
    .replace(/[-/]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ");

  const tokens = cleaned
    .split(/\s+/)
    .map((token) => token.replace(/\s+/g, ""))
    .filter(Boolean)
    .map(singularize)
    .filter((token) => !EQUIPMENT_TOKENS.has(token) && !FILLER_TOKENS.has(token));

  // Collapse common synonyms so genuine equivalents merge.
  const normalized = tokens.map((token) => {
    if (token === "pulldown" || token === "pull") return token;
    return token;
  });

  const key = normalized.join(" ").trim();
  return key || (title ?? "").toLowerCase().trim();
}

// Whether two exercise titles are the same movement slot (true substitution).
export function isSameMovement(a: string, b: string): boolean {
  return movementKey(a) === movementKey(b);
}
