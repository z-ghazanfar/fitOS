// Resolves ExerciseDB media + targeted muscles for the exercises you actually log
// in Hevy, and caches them to lib/data/exercisedb-cache.json so page renders are
// fast and offline. ExerciseDB is the source of images/gifs and targeted muscles.
//
// Run: node --env-file=.env scripts/seed-exercisedb-cache.mjs
//
// Data source: https://oss.exercisedb.dev (AscendAPI free tier) — attribution required.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const EDB = "https://oss.exercisedb.dev/api/v1";
const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "../lib/data/exercisedb-cache.json");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normalize(value) {
  return String(value ?? "").toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}
function stem(token) {
  return token.length > 3 && token.endsWith("s") && !token.endsWith("ss") ? token.slice(0, -1) : token;
}
const STOP = new Set(["the", "a", "an", "with", "and", "to", "of", "on", "in", "for", "your", "up"]);
function tokens(value) {
  return normalize(value).split(" ").filter((t) => t.length > 1 && !STOP.has(t)).map(stem);
}

async function api(path, attempt = 0) {
  const res = await fetch(`${EDB}${path}`, { headers: { accept: "application/json" } });
  if (res.status === 429 || res.status >= 500) {
    if (attempt >= 6) throw new Error(`${res.status} for ${path}`);
    await sleep(Math.min(9000, 800 * 2 ** attempt));
    return api(path, attempt + 1);
  }
  if (!res.ok) return null;
  return res.json();
}

function scoreMatch(queryTokens, name) {
  const set = new Set(tokens(name));
  const q = new Set(queryTokens);
  let overlap = 0;
  for (const t of q) if (set.has(t)) overlap += 1;
  if (!overlap) return 0;
  const union = q.size + set.size - overlap;
  return (overlap / union) * 0.5 + (overlap / q.size) * 0.5;
}

async function resolveTitle(title) {
  const json = await api(`/exercises/search?search=${encodeURIComponent(title)}&limit=12`);
  const rows = json?.data ?? [];
  if (!rows.length) return null;

  const key = normalize(title);
  const qt = tokens(title);
  let best = null;
  let bestScore = 0;
  for (const row of rows) {
    if (normalize(row.name) === key) {
      best = row;
      bestScore = Infinity;
      break;
    }
    const score = scoreMatch(qt, row.name);
    if (score > bestScore) {
      bestScore = score;
      best = row;
    }
  }
  if (!best || (bestScore !== Infinity && bestScore < 0.34)) return null;

  const detailJson = await api(`/exercises/${best.exerciseId}`);
  const detail = detailJson?.data ?? best;
  return {
    exerciseId: best.exerciseId,
    name: detail.name ?? best.name,
    gifUrl: detail.gifUrl ?? best.gifUrl ?? null,
    target: detail.targetMuscles ?? [],
    secondary: detail.secondaryMuscles ?? [],
    bodyParts: detail.bodyParts ?? [],
    instructions: (detail.instructions ?? []).map((s) => String(s).replace(/^Step:\s*\d+\s*/i, "").trim()).filter(Boolean),
  };
}

async function main() {
  const prisma = new PrismaClient();
  const rows = await prisma.hevyExerciseSet.findMany({ select: { exerciseTitle: true }, distinct: ["exerciseTitle"] });
  await prisma.$disconnect();

  const titles = Array.from(new Set(rows.map((r) => r.exerciseTitle).filter(Boolean)));
  const cache = existsSync(OUT) ? JSON.parse(await readFile(OUT, "utf8")) : {};

  let resolved = 0;
  let done = 0;
  for (const title of titles) {
    const key = normalize(title);
    if (!cache[key]?.gifUrl) {
      try {
        const entry = await resolveTitle(title);
        if (entry) {
          cache[key] = { ...entry, sourceTitle: title };
          resolved += 1;
        } else {
          cache[key] = cache[key] ?? { exerciseId: null, gifUrl: null, target: [], secondary: [], bodyParts: [], instructions: [], sourceTitle: title };
        }
      } catch (error) {
        // leave for a later run
      }
      await sleep(450);
    }
    done += 1;
    process.stdout.write(`\rResolved ${resolved} / processed ${done}/${titles.length}`);
  }

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(cache, null, 0), "utf8");
  process.stdout.write(`\nWrote ${Object.keys(cache).length} cached titles (${resolved} new with media) to ${OUT}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
