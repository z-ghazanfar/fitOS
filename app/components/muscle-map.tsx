"use client";

import bodyData from "@/lib/data/body-muscles.json";
import { bodyFillColor, type MuscleId, type MuscleVolume } from "@/lib/training-muscle-model";

type PathGroup = { common?: string[]; left?: string[]; right?: string[] };
type BodyPart = { slug: string; color: string; path: PathGroup };
type BodyData = {
  viewBox: { front: string; back: string; both: string };
  outline: { front: string | null; back: string | null };
  front: BodyPart[];
  back: BodyPart[];
};

const data = bodyData as BodyData;

const slugToMuscle: Record<string, MuscleId> = {
  chest: "chest",
  biceps: "biceps",
  triceps: "triceps",
  "upper-back": "lats",
  "lower-back": "lats",
  trapezius: "traps",
  quadriceps: "quads",
  hamstring: "hamstrings",
  gluteal: "glutes",
  calves: "calves",
  abs: "abs",
  obliques: "abs",
  adductors: "adductors",
  forearm: "forearms",
  neck: "neck",
};

function pathsFor(part: BodyPart): string[] {
  return [...(part.path.common ?? []), ...(part.path.left ?? []), ...(part.path.right ?? [])];
}

export function MuscleMap({ muscles, height = 220 }: { muscles: MuscleVolume[]; height?: number }) {
  const byId = new Map<MuscleId, MuscleVolume>();
  for (const muscle of muscles) byId.set(muscle.id, muscle);

  // Deltoids are a single shape in the silhouette — color it by whichever head is
  // carrying the most relative volume so the highlight tracks real shoulder work.
  const delts = [byId.get("frontDelts"), byId.get("sideDelts"), byId.get("rearDelts")].filter(Boolean) as MuscleVolume[];
  const deltLead = delts.sort((a, b) => b.percentOfMax - a.percentOfMax)[0];
  const deltColor = bodyFillColor(deltLead);

  const colorForSlug = (slug: string): string => {
    if (slug === "deltoids") return deltColor;
    const id = slugToMuscle[slug];
    if (!id) return "var(--push-muscle-idle)";
    return bodyFillColor(byId.get(id));
  };

  const renderParts = (parts: BodyPart[]) =>
    parts.map((part) => {
      const structural = part.slug === "hair" || part.slug === "head";
      const fill = structural ? "var(--push-body-2)" : colorForSlug(part.slug);
      return pathsFor(part).map((d, index) => (
        <path key={`${part.slug}-${index}`} d={d} fill={fill} stroke="rgba(0,0,0,0.35)" strokeWidth={0.6} />
      ));
    });

  return (
    <svg className="push-bodymap" viewBox={data.viewBox.both} style={{ height, width: "auto" }} role="img" aria-label="Muscle training zones">
      {data.outline.front ? <path d={data.outline.front} fill="var(--push-body)" /> : null}
      {data.outline.back ? <path d={data.outline.back} fill="var(--push-body)" /> : null}
      {renderParts(data.front)}
      {renderParts(data.back)}
      {data.outline.front ? <path d={data.outline.front} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth={1.4} /> : null}
      {data.outline.back ? <path d={data.outline.back} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth={1.4} /> : null}
    </svg>
  );
}
