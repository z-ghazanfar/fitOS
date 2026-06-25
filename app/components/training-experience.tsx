"use client";

import { useMemo, useState } from "react";

import { generateRecommendationsAction } from "@/app/actions";
import { EmptyState } from "@/app/components/ui-primitives";
import { MuscleMap } from "@/app/components/muscle-map";
import {
  barColor,
  inferMuscleCredits,
  type MuscleGroup,
  type MuscleId,
  type MuscleVolume,
  type MuscleZone,
} from "@/lib/training-muscle-model";

type SetRow = {
  id: string;
  setIndex: number;
  weight: string;
  reps: string;
  rpe: string;
  rpeTone: "secondary-text" | "tertiary-text" | "danger-text";
  volume: string;
};

type PrPoint = { label: string; oneRmLb: number };

type TargetRow = {
  id: string;
  exerciseTitle: string;
  equipment: string;
  media: string | null;
  isGif: boolean;
  target: string[];
  secondary: string[];
  instructions: string[];
  prHistory: PrPoint[];
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
  targetWeight: string;
  targetPrescription: string;
  setPlan: SetPlanRow[];
  hasVariedPlan: boolean;
  substitutionNote: string | null;
  rationale: string;
  bestOneRm: string;
  strategy: string;
  progressNote: string;
  progressTone: "up" | "flat" | "down";
  sets: SetRow[];
};

type SetPlanRow = { kind: "heavy" | "backoff" | "normal"; weight: string; reps: string; rpe: string };

type ProgramExercise = {
  id: string;
  title: string;
  media: string | null;
  isGif: boolean;
  prescription: string;
};

type ProgramDay = {
  id: string;
  dayLabel: string;
  splitName: string;
  isRest: boolean;
  isNext: boolean;
  lastTrained: string | null;
  exercises: ProgramExercise[];
};

type WorkoutLog = {
  id: string;
  title: string;
  date: string;
  duration: string;
  volume: string;
  exerciseCount: number;
};

type WeekDay = {
  id: string;
  index: number;
  label: string;
  splitName: string;
  isRest: boolean;
  isNext: boolean;
  trained: boolean;
};

type TodayPlan = { splitName: string; exerciseCount: number };

type ProgramStats = {
  weeklyVolumeLb: number;
  volumeDeltaPct: number;
  workoutsThisWeek: number;
  trainingDayTarget: number;
  avgDuration: number;
  prsThisWeek: number;
};

const tabs = [
  { id: "today", label: "Today" },
  { id: "volume", label: "Volume" },
  { id: "program", label: "Program" },
] as const;

type TabId = (typeof tabs)[number]["id"];

const muscleFilters: Array<{ label: string; value: MuscleGroup }> = [
  { label: "All muscles", value: "all" },
  { label: "Chest", value: "chest" },
  { label: "Shoulders", value: "shoulders" },
  { label: "Arms", value: "arms" },
  { label: "Legs", value: "legs" },
  { label: "Back", value: "back" },
];

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function titleCase(value: string) {
  return value.replace(/\b\w/g, (char) => char.toUpperCase());
}

function zoneLabel(muscle: MuscleVolume) {
  if (muscle.zone === "focus") return "Focus zone";
  if (muscle.zone === "growth") return "Growth zone";
  if (muscle.zone === "max") return "At max volume";
  return `${Math.max(muscle.setsToGrowth, 1)} sets to grow`;
}

function zoneClass(zone: MuscleZone) {
  if (zone === "focus") return "zf";
  if (zone === "growth") return "zg";
  if (zone === "max") return "zx";
  return "zm";
}

function MuscleIcon({ id }: { id: MuscleId }) {
  const stroke = "#8a8a8f";
  const props = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none" } as const;
  if (id === "chest") {
    return (
      <svg {...props}><path d="M3 6c2 0 4 2 4 6s-2 8-4 8M21 6c-2 0-4 2-4 6s2 8 4 8M7 12h10" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" /></svg>
    );
  }
  if (id === "frontDelts" || id === "sideDelts" || id === "rearDelts") {
    return (
      <svg {...props}><circle cx="12" cy="5" r="3" stroke={stroke} strokeWidth="1.5" /><path d="M5 10h14M5 10c0 6 1 9 7 9s7-3 7-9" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" /></svg>
    );
  }
  if (id === "biceps" || id === "triceps" || id === "forearms") {
    return (
      <svg {...props}><path d="M8 20V10c0-3 2-6 4-6s4 3 4 6v10" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" /><path d="M8 14h8" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" /></svg>
    );
  }
  if (id === "lats" || id === "traps") {
    return (
      <svg {...props}><path d="M5 6h14M7 6c-1 4-1 9 5 12 6-3 6-8 5-12" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" /><path d="M9 12h6" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" /></svg>
    );
  }
  if (id === "glutes") {
    return (
      <svg {...props}><path d="M4 8c1 0 3 1 5 5 2-4 4-5 5-5 2 0 4 2 4 6s-2 6-8 6-8-2-8-6c0-4 2-6 2-6z" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" /></svg>
    );
  }
  if (id === "quads" || id === "hamstrings" || id === "calves" || id === "adductors") {
    return (
      <svg {...props}><path d="M9 4v16M15 4v16M9 12h6" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" /></svg>
    );
  }
  return (
    <svg {...props}><rect x="5" y="5" width="14" height="14" rx="3" stroke={stroke} strokeWidth="1.5" /></svg>
  );
}

function Bars({ muscle }: { muscle: MuscleVolume }) {
  return (
    <div className="push-bars">
      {Array.from({ length: muscle.maxWeeklySets }, (_, index) => (
        <span key={index} className="push-bar" style={{ background: barColor(index, muscle.sets, muscle.maxWeeklySets) }} />
      ))}
    </div>
  );
}

function PrChart({ data }: { data: PrPoint[] }) {
  if (data.length < 2) return null;
  const width = 330;
  const height = 96;
  const padX = 14;
  const padY = 18;
  const values = data.map((point) => point.oneRmLb);
  const min = Math.min(...values) - 10;
  const max = Math.max(...values) + 10;
  const xs = data.map((_, index) => padX + (index / (data.length - 1)) * (width - padX * 2));
  const ys = values.map((value) => height - padY - ((value - min) / Math.max(max - min, 1)) * (height - padY * 2));
  const path = xs
    .map((x, index) =>
      index === 0 ? `M${x},${ys[index]}` : `C${(x + xs[index - 1]) / 2},${ys[index - 1]} ${(x + xs[index - 1]) / 2},${ys[index]} ${x},${ys[index]}`,
    )
    .join(" ");
  const area = `${path} L${xs[xs.length - 1]},${height} L${xs[0]},${height} Z`;
  const last = xs.length - 1;
  return (
    <svg className="push-prchart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Estimated 1RM trend">
      <defs>
        <linearGradient id="push-pr-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--yellow)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--yellow)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#push-pr-fill)" />
      <path d={path} fill="none" stroke="var(--yellow)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {xs.map((x, index) => (index === last ? null : <circle key={index} cx={x} cy={ys[index]} r="2.4" fill="var(--yellow)" opacity="0.35" />))}
      <circle cx={xs[last]} cy={ys[last]} r="5" fill="var(--yellow)" />
    </svg>
  );
}

function ExerciseThumb({ media, isGif, title, size = "md" }: { media: string | null; isGif?: boolean; title: string; size?: "sm" | "md" }) {
  const [errored, setErrored] = useState(false);
  const initials = title.split(" ").slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  if (!media || errored) {
    return <span className={cx("push-thumb", `push-thumb-${size}`, "push-thumb-fallback")}>{initials}</span>;
  }
  return (
    <span className={cx("push-thumb", `push-thumb-${size}`)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={media} alt={title} loading="lazy" onError={() => setErrored(true)} />
    </span>
  );
}

function primaryVolumesFor(title: string, muscles: MuscleVolume[]): MuscleVolume[] {
  const ids = inferMuscleCredits(title)
    .filter((credit) => credit.role === "primary" || credit.credit >= 0.6)
    .map((credit) => credit.muscleId);
  const seen = new Set<MuscleId>();
  const result: MuscleVolume[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const muscle = muscles.find((item) => item.id === id);
    if (muscle) {
      result.push(muscle);
      seen.add(id);
    }
    if (result.length >= 2) break;
  }
  return result;
}

function ExerciseDetail({ target, muscles, onBack }: { target: TargetRow; muscles: MuscleVolume[]; onBack: () => void }) {
  const trained = primaryVolumesFor(target.exerciseTitle, muscles);
  return (
    <div className="push-fade" style={{ paddingBottom: 28 }}>
      <div className="push-det-hd">
        <button className="push-bkbtn" type="button" onClick={onBack} aria-label="Back">
          <svg width="14" height="14" fill="none" viewBox="0 0 24 24"><path d="M15 19l-7-7 7-7" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <div>
          <div className="push-det-nm">{titleCase(target.exerciseTitle)}</div>
          <div className="push-det-eq">{target.equipment}</div>
        </div>
      </div>

      <div className="push-det-media">
        <ExerciseThumb media={target.media} isGif={target.isGif} title={target.exerciseTitle} />
        <div className="push-det-media-copy">
          <span className="push-eyebrow">Next target</span>
          <strong>{target.setPlan.length ? target.targetPrescription : target.targetWeight}</strong>
          <small>{target.setPlan.length ? `best ${target.bestOneRm}` : `${target.targetPrescription} reps · best ${target.bestOneRm}`}</small>
          <span className={cx("push-strategy", target.strategy.toLowerCase().includes("reset") && "reset")}>{target.strategy}</span>
        </div>
      </div>

      {target.setPlan.length ? (
        <div className="push-setplan push-setplan-det">
          {target.setPlan.map((set, i) => (
            <div key={i} className={cx("push-spset", set.kind)}>
              <span className="push-spkind">{set.kind === "backoff" ? "Back-off" : set.kind === "heavy" ? "Heavy" : "Working"}</span>
              <span className="push-spval">{set.weight} × {set.reps}</span>
              <small className="push-sprpe">{set.rpe}</small>
            </div>
          ))}
        </div>
      ) : null}

      {target.substitutionNote ? <div className="push-subnote push-subnote-det">{target.substitutionNote}</div> : null}

      <div className={cx("push-rephint", target.progressTone)}>
        <span className="push-reddot" />
        <span className="push-reptxt">{target.progressNote}</span>
      </div>

      <div className="push-card push-card-pad">
        <p className="push-rationale">{target.rationale}</p>
      </div>

      {target.prHistory.length >= 2 ? (
        <div className="push-prc">
          <div className="push-pr-row"><span className="push-pr-val">{target.prHistory[target.prHistory.length - 1].oneRmLb}</span><span className="push-pr-kg">lb e1RM</span></div>
          <div className="push-pr-today">{target.prHistory[target.prHistory.length - 1].label}</div>
          <PrChart data={target.prHistory} />
        </div>
      ) : null}

      {trained.length ? (
        <div className="push-det-sec">
          <div className="push-det-sl">Muscles trained</div>
          {trained.map((muscle) => (
            <div key={muscle.id} className="push-mt-row">
              <div className="push-mt-ic"><MuscleIcon id={muscle.id} /></div>
              <div className="push-mt-copy">
                <div className="push-mt-nm">{muscle.name}</div>
                <div className="push-mt-fr">{muscle.sets} of {muscle.maxWeeklySets} weekly sets</div>
              </div>
              <b className={cx("push-zbadge", zoneClass(muscle.zone))}>{zoneLabel(muscle)}</b>
            </div>
          ))}
          {target.target.length || target.secondary.length ? (
            <div className="push-mt-tags">
              {target.target.map((muscle) => <span className="push-tag primary" key={`t-${muscle}`}>{titleCase(muscle)}</span>)}
              {target.secondary.map((muscle) => <span className="push-tag" key={`s-${muscle}`}>{titleCase(muscle)}</span>)}
            </div>
          ) : null}
        </div>
      ) : null}

      {target.sets.length ? (
        <div className="push-det-sec">
          <div className="push-det-sl">Last session</div>
          {target.sets.map((set) => (
            <div key={set.id} className="push-srow static">
              <div className="push-snum push-sn-done">{set.setIndex + 1}</div>
              <div className="push-sfields">
                <span className="push-sval">{set.weight}</span>
                <span className="push-sx">×</span>
                <span className="push-sval">{set.reps} reps</span>
                <span className={cx("push-srpe", set.rpeTone)}>RPE {set.rpe}</span>
              </div>
              <small className="push-svol">{set.volume}</small>
            </div>
          ))}
        </div>
      ) : null}

      {target.instructions.length ? (
        <div className="push-det-sec">
          <div className="push-det-sl">How to perform</div>
          <ol className="push-steps">
            {target.instructions.map((step, index) => (
              <li key={index}><span>{index + 1}</span><p>{step}</p></li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}

export function TrainingExperience({
  nextSplit,
  todayPlan,
  weekStrip,
  focusMuscles,
  targetRows,
  muscleRows,
  projectedMuscleRows,
  programDays,
  workoutLogs,
  programStats,
  lastMatchingWorkout,
}: {
  nextSplit: string;
  todayPlan: TodayPlan;
  weekStrip: WeekDay[];
  focusMuscles: string[];
  targetRows: TargetRow[];
  muscleRows: MuscleVolume[];
  projectedMuscleRows: MuscleVolume[];
  programDays: ProgramDay[];
  workoutLogs: WorkoutLog[];
  programStats: ProgramStats;
  lastMatchingWorkout?: string;
}) {
  const [tab, setTab] = useState<TabId>("today");
  const [volumeMode, setVolumeMode] = useState<"last7" | "predict">("last7");
  const [filter, setFilter] = useState<MuscleGroup>("all");
  const [openId, setOpenId] = useState<string | null>(null);

  const targetById = useMemo(() => {
    const map = new Map<string, TargetRow>();
    for (const target of targetRows) map.set(target.id, target);
    return map;
  }, [targetRows]);
  const targetByTitle = useMemo(() => {
    const map = new Map<string, TargetRow>();
    for (const target of targetRows) map.set(target.exerciseTitle, target);
    return map;
  }, [targetRows]);

  const activeMuscles = volumeMode === "predict" ? projectedMuscleRows : muscleRows;
  const shownMuscles = activeMuscles.filter((muscle) => muscle.group.includes(filter));
  const openTarget = openId ? targetById.get(openId) ?? null : null;

  const isRestDay = nextSplit === "Rest";

  return (
    <section className="push-app">
      <div className="push-screen" key={openId ? `det-${openId}` : tab}>
        {openTarget ? (
          <ExerciseDetail target={openTarget} muscles={projectedMuscleRows} onBack={() => setOpenId(null)} />
        ) : tab === "today" ? (
          <div className="push-fade">
            <div className="push-topbar">
              <div>
                <div className="push-title">{isRestDay ? "Rest day" : nextSplit}</div>
                <div className="push-sub">{isRestDay ? "Recovery · protect sleep" : `Next session · ${todayPlan.exerciseCount} exercises`}</div>
              </div>
              <form action={generateRecommendationsAction}>
                <button className="push-ib" type="submit" aria-label="Regenerate plan">
                  <svg width="16" height="16" fill="none" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" stroke="#aaa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /><path d="M3 3v5h5" stroke="#aaa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              </form>
            </div>

            {focusMuscles.length ? (
              <div className="push-focusbar">
                <span>Focus</span>
                {focusMuscles.map((muscle) => <i key={muscle}>{muscle}</i>)}
              </div>
            ) : null}

            {isRestDay ? (
              <div className="push-card push-card-pad">
                <p className="push-rest-copy">Your split maps the next day as rest. Keep steps easy, protect sleep and hit your calories — the next session absorbs better when you recover hard.</p>
              </div>
            ) : targetRows.length ? (
              <div className="push-today-grid">
              {targetRows.map((target) => {
                return (
                  <div key={target.id} className="push-exbl">
                    <button className="push-exbl-hd" type="button" onClick={() => setOpenId(target.id)}>
                      <ExerciseThumb media={target.media} isGif={target.isGif} title={target.exerciseTitle} />
                      <div className="push-exbl-name">
                        <div className="push-eq-lbl">{target.equipment}</div>
                        <div className="push-ex-nm">{titleCase(target.exerciseTitle)}</div>
                      </div>
                      <svg className="push-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M9 5l7 7-7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>

                    <div className="push-target">
                      <div className="push-target-main">
                        <span className="push-eyebrow">Target this session</span>
                        {target.setPlan.length ? (
                          <strong>{target.targetPrescription}</strong>
                        ) : (
                          <strong>{target.targetWeight}<i> · {target.targetPrescription} reps</i></strong>
                        )}
                      </div>
                      <span className={cx("push-strategy", target.strategy.toLowerCase().includes("reset") && "reset")}>{target.strategy}</span>
                    </div>

                    {target.setPlan.length ? (
                      <div className="push-setplan">
                        {target.setPlan.map((set, i) => (
                          <div key={i} className={cx("push-spset", set.kind)}>
                            <span className="push-spkind">{set.kind === "backoff" ? "Back-off" : set.kind === "heavy" ? "Heavy" : "Working"}</span>
                            <span className="push-spval">{set.weight} × {set.reps}</span>
                            <small className="push-sprpe">{set.rpe}</small>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {target.substitutionNote ? <div className="push-subnote">{target.substitutionNote}</div> : null}

                    <div className={cx("push-rephint", target.progressTone)}>
                      <span className="push-reddot" />
                      <span className="push-reptxt">{target.progressNote}</span>
                    </div>

                    {target.sets.length ? (
                      <div className="push-lastsets">
                        {target.sets.slice(0, 4).map((set) => (
                          <div key={set.id} className="push-srow">
                            <div className="push-snum push-sn-idle">{set.setIndex + 1}</div>
                            <div className="push-sfields">
                              <span className="push-sval">{set.weight}</span>
                              <span className="push-sx">×</span>
                              <span className="push-sval">{set.reps}</span>
                              <span className="push-su">reps</span>
                            </div>
                            <small className={cx("push-srpe", set.rpeTone)}>RPE {set.rpe}</small>
                          </div>
                        ))}
                        <div className="push-lastsets-foot">Last logged {target.sets.length} sets · tap for full history</div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              </div>
            ) : (
              <div className="push-card push-card-pad">
                <EmptyState title="No plan yet" detail="Sync Hevy and tap regenerate to build coaching targets for your next session." />
              </div>
            )}
          </div>
        ) : tab === "volume" ? (
          <div className="push-fade">
            <div className="push-topbar">
              <div>
                <div className="push-title">Volume</div>
                <div className="push-sub">{volumeMode === "predict" ? "Sets per muscle · after next workout" : "Sets per muscle · last 7 days"}</div>
              </div>
            </div>

            <div className="push-tog-row">
              <div className="push-toggler">
                <button className={cx("push-tog-btn", volumeMode === "last7" && "on")} type="button" onClick={() => setVolumeMode("last7")}>Last 7 days</button>
                <button className={cx("push-tog-btn", volumeMode === "predict" && "on")} type="button" onClick={() => setVolumeMode("predict")}>After next workout</button>
              </div>
            </div>

            <div className="push-chips">
              {muscleFilters.map((item) => (
                <button key={item.value} className={cx("push-chip", filter === item.value && "on")} type="button" onClick={() => setFilter(item.value)}>{item.label}</button>
              ))}
            </div>

            <div className="push-volume-grid">
            <div className="push-bmc">
              <div className="push-bmc-body"><MuscleMap muscles={activeMuscles} height={240} /></div>
              <div className="push-legend">
                <span><i style={{ background: "var(--blue)" }} /> Maintaining</span>
                <span><i style={{ background: "var(--green)" }} /> Growth</span>
                <span><i style={{ background: "var(--yellow)" }} /> Focus</span>
              </div>
            </div>

            <div className="push-mlist">
              {shownMuscles.map((muscle) => (
                <div key={muscle.id} className="push-mitem">
                  <div className="push-mitem-top">
                    <div>
                      <div className="push-mname">{muscle.name}</div>
                      <div className="push-msets">{muscle.sets} of {muscle.maxWeeklySets} weekly sets</div>
                    </div>
                    <b className={cx("push-zbadge", zoneClass(muscle.zone))}>{zoneLabel(muscle)}</b>
                  </div>
                  <div className="push-mbar">
                    <div className="push-mic"><MuscleIcon id={muscle.id} /></div>
                    <Bars muscle={muscle} />
                  </div>
                </div>
              ))}
            </div>
            </div>

            <div className="push-zone-note">
              <div className="push-det-sl">What training zones mean</div>
              <ul>
                <li><i style={{ background: "var(--blue)" }} /><span><b>Maintaining</b> — enough volume to hold, not enough to grow.</span></li>
                <li><i style={{ background: "var(--green)" }} /><span><b>Growth</b> — productive volume; the muscle is likely growing.</span></li>
                <li><i style={{ background: "var(--yellow)" }} /><span><b>Focus</b> — high volume, growing fast with diminishing returns.</span></li>
                <li><i style={{ background: "var(--red)" }} /><span><b>At max</b> — at your recoverable ceiling; hold or back off.</span></li>
              </ul>
            </div>
          </div>
        ) : (
          <div className="push-fade">
            <div className="push-topbar">
              <div>
                <div className="push-title">Program</div>
                <div className="push-sub">{programStats.trainingDayTarget} training days · {nextSplit} next</div>
              </div>
            </div>

            <div className="push-week-strip">
              {weekStrip.map((day) => (
                <div key={day.id} className="push-wd">
                  <div className="push-wd-lbl">{day.label}</div>
                  <div className={cx("push-wd-num", day.isNext && "tdy", day.trained && "dn")}>{day.index}</div>
                  <div className={cx("push-wd-dot", day.trained && "dn")} />
                </div>
              ))}
            </div>

            <div className="push-sg">
              <div className="push-sc">
                <div className="push-sc-l">Weekly volume</div>
                <div><span className="push-sc-v">{(programStats.weeklyVolumeLb / 1000).toFixed(1)}</span><span className="push-sc-u"> k lb</span></div>
                <div className={cx("push-sc-d", programStats.volumeDeltaPct >= 0 ? "du" : "dn2")}>{programStats.volumeDeltaPct >= 0 ? "↑" : "↓"} {Math.abs(programStats.volumeDeltaPct)}% vs last week</div>
              </div>
              <div className="push-sc">
                <div className="push-sc-l">Workouts done</div>
                <div><span className="push-sc-v">{programStats.workoutsThisWeek}</span><span className="push-sc-u"> / {programStats.trainingDayTarget}</span></div>
                <div className="push-sc-d du">This week</div>
              </div>
              <div className="push-sc">
                <div className="push-sc-l">Avg duration</div>
                <div><span className="push-sc-v">{programStats.avgDuration || "--"}</span><span className="push-sc-u"> min</span></div>
                <div className="push-sc-d dn2">Recent sessions</div>
              </div>
              <div className="push-sc">
                <div className="push-sc-l">PRs this week</div>
                <div><span className="push-sc-v">{programStats.prsThisWeek}</span></div>
                <div className="push-sc-d du">e1RM bests</div>
              </div>
            </div>

            <div className="push-slbl">This week</div>
            <div className="push-program-grid">
            {programDays.map((day) => (
              <div key={day.id} className={cx("push-dc", day.isNext && "td")}>
                <div className="push-dc-top">
                  <div>
                    <div className="push-dc-nm">{day.isRest ? "Rest" : day.splitName}</div>
                    <div className="push-dc-dy">{day.dayLabel}{day.lastTrained ? ` · last ${day.lastTrained}` : ""}</div>
                  </div>
                  {day.isNext ? <span className="push-next-badge">Next</span> : null}
                </div>
                {day.isRest ? (
                  <div className="push-rest-dy">Rest &amp; recovery</div>
                ) : day.exercises.length ? (
                  <div className="push-ex-tags">
                    {day.exercises.map((exercise) => {
                      const target = targetByTitle.get(exercise.title);
                      return (
                        <button
                          key={exercise.id}
                          className="push-ex-tag"
                          type="button"
                          onClick={() => (target ? setOpenId(target.id) : undefined)}
                          disabled={!target}
                        >
                          {titleCase(exercise.title)}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="push-rest-dy">No logged history yet</div>
                )}
              </div>
            ))}
            </div>

            <div className="push-slbl">Recent sessions</div>
            <div className="push-mlist">
              {workoutLogs.slice(0, 6).map((workout) => (
                <div key={workout.id} className="push-hist-row">
                  <div>
                    <div className="push-mname">{workout.title}</div>
                    <div className="push-msets">{workout.date} · {workout.exerciseCount} exercises · {workout.duration}</div>
                  </div>
                  <b className="push-hist-vol">{workout.volume}</b>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="push-tabbar" role="tablist" aria-label="Training views">
        {tabs.map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id && !openTarget}
            className={cx("push-tab", tab === item.id && !openTarget && "on")}
            type="button"
            onClick={() => { setOpenId(null); setTab(item.id); }}
          >
            <TabIcon id={item.id} on={tab === item.id && !openTarget} />
            <span className="push-tab-lbl">{item.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function TabIcon({ id, on }: { id: TabId; on: boolean }) {
  const c = on ? "#fff" : "rgba(255,255,255,0.32)";
  const w = on ? 2 : 1.7;
  if (id === "today") {
    return (
      <svg width="22" height="22" fill="none" viewBox="0 0 24 24">
        <rect x="3" y="4" width="18" height="17" rx="3" stroke={c} strokeWidth={w} />
        <path d="M3 9h18M8 2v3M16 2v3" stroke={c} strokeWidth={w} strokeLinecap="round" />
        <circle cx="8" cy="14" r="1.2" fill={c} /><circle cx="12" cy="14" r="1.2" fill={c} /><circle cx="16" cy="14" r="1.2" fill={c} />
      </svg>
    );
  }
  if (id === "volume") {
    return (
      <svg width="22" height="22" fill="none" viewBox="0 0 24 24"><path d="M18 20V10M12 20V4M6 20v-6" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" /></svg>
    );
  }
  return (
    <svg width="22" height="22" fill="none" viewBox="0 0 24 24"><path d="M6.5 6.5h11M6.5 17.5h11M5 6.5H3M21 6.5h-2M5 17.5H3M21 17.5h-2M5 6.5v11M19 6.5v11" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" /></svg>
  );
}
