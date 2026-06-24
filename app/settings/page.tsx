import Link from "next/link";
import { cookies } from "next/headers";
import { CoachPrimaryGoal, IntegrationProvider, Prisma } from "@prisma/client";
import { getCoachProfileWithRevisions } from "@/lib/ai/coach-profile";
import { requireOnboardedUser } from "@/lib/auth/session";
import { oauthScopes } from "@/lib/auth/oauth";
import { prisma } from "@/lib/prisma";
import {
  approveWaitlistEntryAction,
  createOAuthClientAction,
  createUserAction,
  disableUserAction,
  importNutritionCsvAction,
  importWeightCsvAction,
  saveNutritionGoalsAction,
  revokeOAuthClientAction,
  rotateOAuthClientSecretAction,
  saveCoachProfileAction,
  saveHevyKeyAction,
  saveOnboardingPreferencesAction,
  saveSharedGptConfigAction,
  restoreUserAction,
  scheduleUserDeletionAction,
} from "@/app/actions";
import { AppFrame } from "@/app/components/app-frame";
import { CommandHeader, Panel, StatusPill } from "@/app/components/ui-primitives";
import { displayDateTime } from "@/lib/dates";
import { getSharedGptConfig, onboardingSelectionsFromModules } from "@/lib/onboarding";
import { activityOptions } from "@/lib/nutrition-goals";

function sharedGptActionSchema(baseUrl: string) {
  const actionBaseUrl = baseUrl.startsWith("https://")
    ? baseUrl
    : "https://replace-with-your-public-https-domain.example";

  const gptScopes = oauthScopes.filter((scope) => scope !== "weight:write");
  const oauthSecurity = [{ FitOsOAuth: [] }];
  const aiResponseSchema = {
    type: "object",
    properties: {
      ok: { type: "boolean" },
    },
    additionalProperties: true,
  };

  return JSON.stringify(
    {
      openapi: "3.1.0",
      info: { title: "FitOS Shared Coach Actions", version: "3.0.0" },
      servers: [{ url: actionBaseUrl }],
      paths: {
        "/api/actions/nutrition/day": {
          get: {
            operationId: "getDailyNutritionTotal",
            summary: "Get the signed-in user's stored daily nutrition total.",
            description:
              "Use this only when the conversation needs the currently stored dashboard total, such as when a new chat starts mid-day. The dashboard stores daily totals only, not meal details.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            parameters: [
              {
                name: "date",
                in: "query",
                required: false,
                schema: { type: "string" },
                description: "Optional day to retrieve. Use YYYY-MM-DD when possible. Defaults to today in America/New_York.",
              },
            ],
            responses: {
              "200": {
                description: "Daily nutrition total returned.",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/NutritionDayResponse" },
                  },
                },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
          put: {
            operationId: "setDailyNutritionTotal",
            summary: "Set the signed-in user's full daily nutrition total.",
            description:
              "After estimating food in chat, send the full current daily total. This overwrites the dashboard total, so repeated calls with the same values are safe. Keep meal details in ChatGPT; send only calories, protein, carbs, and fat.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/NutritionDaySetRequest",
                  },
                },
              },
            },
            responses: {
              "200": {
                description: "Daily nutrition total saved.",
                content: {
                  "application/json": {
                    schema: {
                      $ref: "#/components/schemas/NutritionDayResponse",
                    },
                  },
                },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
        },
        "/api/actions/nutrition/goals": {
          get: {
            operationId: "getNutritionGoals",
            summary: "Get the signed-in user's metrics and nutrition goals.",
            description:
              "Use this before suggesting target changes. Returns stored height, body weight, age, activity level, calorie goal, protein goal, carb goal, and fat goal.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            responses: {
              "200": {
                description: "Nutrition goals returned.",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/NutritionGoalsResponse" },
                  },
                },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
          put: {
            operationId: "updateNutritionGoals",
            summary: "Update the signed-in user's metrics and nutrition goals.",
            description:
              "Use after discussing the change with the user. Set estimateFromMetrics to true when the user provides height, weight, age, and activity level and wants FitOS to calculate a starting calorie and macro target.",
            security: oauthSecurity,
            "x-openai-isConsequential": true,
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/NutritionGoalsUpdateRequest" },
                },
              },
            },
            responses: {
              "200": {
                description: "Nutrition goals updated.",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/NutritionGoalsResponse" },
                  },
                },
              },
              "400": { description: "Invalid update payload." },
              "401": { description: "OAuth sign-in required." },
            },
          },
        },
        "/api/ai/coach-report": {
          get: {
            operationId: "getFitOsCoachReport",
            summary: "Get the primary FitOS coaching report.",
            description:
              "Use this first for most coaching questions. It combines the stored coach profile, objective 30/60/90 day gym performance inputs, calories, protein, weight trend, recovery, and fatigue context.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            parameters: [
              {
                name: "window",
                in: "query",
                required: false,
                schema: { type: "integer", enum: [30, 60, 90], default: 30 },
                description: "Lookback window in days.",
              },
            ],
            responses: {
              "200": {
                description: "Coaching report.",
                content: { "application/json": { schema: aiResponseSchema } },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
        },
        "/api/ai/coach-profile": {
          get: {
            operationId: "getFitOsCoachProfile",
            summary: "Get the persistent FitOS coach profile and recent revisions.",
            description:
              "Use this when the conversation needs the stored goal, phase, priorities, notes, or recent profile memory.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            responses: {
              "200": {
                description: "Coach profile and revision history.",
                content: { "application/json": { schema: aiResponseSchema } },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
          put: {
            operationId: "updateFitOsCoachProfile",
            summary: "Update the persistent FitOS coach profile.",
            description:
              "Use only after discussing the profile change with the user. Every update must include a clear changeReason so future chats understand why the profile changed.",
            security: oauthSecurity,
            "x-openai-isConsequential": true,
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/CoachProfileUpdateRequest" },
                },
              },
            },
            responses: {
              "200": {
                description: "Coach profile updated.",
                content: { "application/json": { schema: aiResponseSchema } },
              },
              "400": { description: "Invalid update payload." },
              "401": { description: "OAuth sign-in required." },
            },
          },
        },
        "/api/ai/snapshot": {
          get: {
            operationId: "getFitOsSnapshot",
            summary: "Get the latest FitOS coaching snapshot.",
            description:
              "Returns current readiness, recent training, nutrition, bodyweight, connected providers, and data freshness. Use this before answering broad coaching questions.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            responses: {
              "200": {
                description: "Current coaching snapshot.",
                content: { "application/json": { schema: aiResponseSchema } },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
        },
        "/api/ai/progression": {
          get: {
            operationId: "getFitOsProgression",
            summary: "Get objective exercise performance summaries.",
            description:
              "Use this when a question needs exercise-level performance inputs. It returns load, volume, estimated 1RM, frequency, recent sessions, and per-workout context so the coach can compare like with like.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            parameters: [
              {
                name: "window",
                in: "query",
                required: false,
                schema: { type: "integer", enum: [30, 60, 90], default: 30 },
                description: "Lookback window in days.",
              },
            ],
            responses: {
              "200": {
                description: "Exercise progression context.",
                content: { "application/json": { schema: aiResponseSchema } },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
        },
        "/api/ai/recovery-training": {
          get: {
            operationId: "getFitOsRecoveryTraining",
            summary: "Get recovery, training load, fueling, and fatigue context.",
            description:
              "Use this when answering readiness, fatigue, deload, or fueling questions. It combines WHOOP, workouts, nutrition, and weight trends.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            parameters: [
              {
                name: "window",
                in: "query",
                required: false,
                schema: { type: "integer", enum: [30, 90], default: 30 },
                description: "Lookback window in days.",
              },
            ],
            responses: {
              "200": {
                description: "Recovery and training-load context.",
                content: { "application/json": { schema: aiResponseSchema } },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
        },
        "/api/ai/workouts": {
          get: {
            operationId: "getFitOsWorkoutHistory",
            summary: "Get compact recent workout and set history.",
            description:
              "Use this when a question needs the details of recent workouts, exercises, sets, loads, reps, RPE, volume, and estimated 1RM.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            parameters: [
              {
                name: "days",
                in: "query",
                required: false,
                schema: { type: "integer", minimum: 1, maximum: 180, default: 90 },
                description: "Number of recent days to retrieve.",
              },
            ],
            responses: {
              "200": {
                description: "Compacted workout history.",
                content: { "application/json": { schema: aiResponseSchema } },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
        },
        "/api/ai/sync-latest": {
          post: {
            operationId: "syncLatestFitOsData",
            summary: "Refresh connected FitOS data sources before analysis.",
            description:
              "Call this when the user asks for the latest status or before high-stakes coaching analysis. It may sync WHOOP and Hevy but does not write advice or training changes.",
            security: oauthSecurity,
            "x-openai-isConsequential": false,
            parameters: [
              {
                name: "force",
                in: "query",
                required: false,
                schema: { type: "string", enum: ["0", "1"], default: "0" },
                description: "Use 1 to bypass the recent-sync freshness guard.",
              },
              {
                name: "days",
                in: "query",
                required: false,
                schema: { type: "integer", minimum: 1, maximum: 180, default: 14 },
                description: "WHOOP lookback window for the sync.",
              },
            ],
            responses: {
              "200": {
                description: "Sync result.",
                content: { "application/json": { schema: aiResponseSchema } },
              },
              "401": { description: "OAuth sign-in required." },
            },
          },
        },
      },
      components: {
        schemas: {
          NutritionDaySetRequest: {
            type: "object",
            required: ["calories", "proteinG", "carbsG", "fatG"],
            properties: {
              date: {
                type: "string",
                description: "Day to overwrite. Use YYYY-MM-DD when possible. Defaults to today in America/New_York.",
              },
              calories: { type: "integer", minimum: 0 },
              proteinG: { type: "number", minimum: 0 },
              carbsG: { type: "number", minimum: 0 },
              fatG: { type: "number", minimum: 0 },
            },
            additionalProperties: false,
          },
          NutritionDay: {
            type: "object",
            properties: {
              date: { type: "string", format: "date-time" },
              calories: { type: "integer", minimum: 0 },
              proteinG: { type: "number", minimum: 0 },
              carbsG: { type: "number", minimum: 0 },
              fatG: { type: "number", minimum: 0 },
            },
            additionalProperties: true,
          },
          NutritionDayResponse: {
            type: "object",
            properties: {
              ok: { type: "boolean" },
              daily: { $ref: "#/components/schemas/NutritionDay" },
            },
            additionalProperties: true,
          },
          NutritionGoalsUpdateRequest: {
            type: "object",
            properties: {
              heightCm: { type: ["number", "null"], minimum: 1, maximum: 260 },
              bodyWeightLb: { type: ["number", "null"], minimum: 1, maximum: 800 },
              age: { type: ["integer", "null"], minimum: 13, maximum: 100 },
              activityLevel: { type: "string", enum: ["sedentary", "light", "moderate", "active", "athlete"] },
              calorieGoal: { type: "integer", minimum: 800, maximum: 8000 },
              proteinGoalG: { type: "integer", minimum: 20, maximum: 500 },
              carbsGoalG: { type: "integer", minimum: 0, maximum: 1200 },
              fatGoalG: { type: "integer", minimum: 10, maximum: 400 },
              estimateFromMetrics: {
                type: "boolean",
                description: "When true, FitOS calculates calorie, protein, carb, and fat goals from the supplied or stored metrics.",
              },
            },
            additionalProperties: false,
          },
          NutritionGoalsResponse: {
            type: "object",
            properties: {
              ok: { type: "boolean" },
              profile: {
                type: "object",
                properties: {
                  heightCm: { type: ["number", "null"] },
                  bodyWeightLb: { type: ["number", "null"] },
                  age: { type: ["integer", "null"] },
                  activityLevel: { type: "string" },
                },
                additionalProperties: true,
              },
              goals: {
                type: "object",
                properties: {
                  calorieGoal: { type: "integer" },
                  proteinGoalG: { type: "integer" },
                  carbsGoalG: { type: "integer" },
                  fatGoalG: { type: "integer" },
                },
                additionalProperties: true,
              },
            },
            additionalProperties: true,
          },
          CoachProfileUpdateRequest: {
            type: "object",
            required: ["changeReason"],
            properties: {
              primaryGoal: {
                type: "string",
                enum: ["RECOMP_LEAN_MUSCLE", "LEAN_BULK", "CUT", "MAINTAIN", "CUSTOM"],
              },
              goalDescription: {
                type: "string",
                description: "Freeform physique/performance goal text.",
              },
              currentPhase: {
                type: "string",
                description: "Current coaching phase, such as beginner_recomp.",
              },
              priority: {
                type: "string",
                description: "Current training/nutrition priorities and tradeoffs.",
              },
              coachNotes: {
                type: "string",
                description: "Persistent memory from coaching conversations that should carry into future chats.",
              },
              changeReason: {
                type: "string",
                description: "Required explanation for why this profile update is being made.",
              },
            },
            additionalProperties: false,
          },
        },
        securitySchemes: {
          FitOsOAuth: {
            type: "oauth2",
            flows: {
              authorizationCode: {
                authorizationUrl: `${actionBaseUrl}/api/oauth/authorize`,
                tokenUrl: `${actionBaseUrl}/api/oauth/token`,
                scopes: Object.fromEntries(gptScopes.map((scope) => [scope, `FitOS ${scope}`])),
              },
            },
          },
        },
      },
    },
    null,
    2,
  );
}

function parseSecretFlash(raw?: string) {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as {
      type: string;
      clientId?: string;
      email?: string;
      tokenPrefix?: string;
      secret?: string;
    };
  } catch {
    return null;
  }
}

async function getWaitlistEntriesForOwner(isOwner: boolean) {
  if (!isOwner) return [];

  try {
    return await prisma.waitlistEntry.findMany({ orderBy: { createdAt: "desc" }, take: 25 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2021") {
      return [];
    }
    throw error;
  }
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireOnboardedUser();
  const params = await searchParams;
  const baseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  const isPublicHttps = baseUrl.startsWith("https://");
  const isOwner = user.role === "owner";
  const cookieStore = await cookies();
  const secretFlash = parseSecretFlash(cookieStore.get("fitos_settings_secret_flash")?.value);
  const [integrations, syncStates, coachProfileResult, oauthClients, users, waitlistEntries, sharedGptConfig] = await Promise.all([
    prisma.integrationToken.findMany({ where: { userId: user.id } }),
    prisma.syncState.findMany({ where: { userId: user.id } }),
    getCoachProfileWithRevisions(user.id),
    isOwner
      ? prisma.oAuthClient.findMany({ orderBy: { createdAt: "desc" } })
      : Promise.resolve([]),
    isOwner
      ? prisma.user.findMany({ orderBy: { createdAt: "asc" } })
      : Promise.resolve([]),
    getWaitlistEntriesForOwner(isOwner),
    getSharedGptConfig(),
  ]);
  const connected = new Set(integrations.map((integration) => integration.provider));
  const syncByProvider = new Map(syncStates.map((state) => [state.provider, state]));
  const whoopLastSyncedAt = syncByProvider.get(IntegrationProvider.WHOOP)?.lastSyncedAt;
  const { profile: coachProfile, revisions: coachProfileRevisions } = coachProfileResult;
  const modules = new Set(user.enabledModules);
  const setupSelections = onboardingSelectionsFromModules(user.enabledModules);
  const usesNutrition = modules.has("nutrition");
  const usesHevy = modules.has("hevy");
  const usesManualTraining = modules.has("manual_training");
  const usesTraining = modules.has("training") || usesHevy || usesManualTraining;
  const usesWhoop = modules.has("whoop");
  const usesAppleHealth = modules.has("apple_health") || modules.has("apple_watch");
  const usesOura = modules.has("oura");
  const usesGarmin = modules.has("garmin");
  const usesRecovery = modules.has("recovery") || usesWhoop || usesAppleHealth || usesOura || usesGarmin;
  const usesWeightImport = usesNutrition || usesTraining || usesRecovery;
  const weightValue = user.bodyWeightLb == null ? "" : user.unitSystem === "metric" ? (user.bodyWeightLb / 2.2046226218).toFixed(1) : user.bodyWeightLb.toFixed(1);
  const heightValue = user.heightCm == null ? "" : user.unitSystem === "metric" ? user.heightCm.toFixed(0) : (user.heightCm / 2.54).toFixed(0);
  const proteinGoal = user.proteinGoalG ?? (user.bodyWeightLb ? Math.round(user.bodyWeightLb * user.proteinGoalPerLb) : "");

  return (
    <AppFrame active="settings">
      <CommandHeader eyebrow="FitOS" title="Command Center">
        <Link className="button secondary" href="/">
          Overview
        </Link>
      </CommandHeader>

      {params.notice ? <div className="toast success" role="status" aria-live="polite">{params.notice}</div> : null}
      {params.error ? <div className="toast error-toast" role="alert">{params.error}</div> : null}
      {secretFlash?.secret ? (
        <div className="toast success" role="status">
          <strong>
            {secretFlash.type === "oauth-client-secret"
              ? `OAuth secret for ${secretFlash.clientId}`
              : secretFlash.type === "shortcut-token"
                ? `Shortcut token ${secretFlash.tokenPrefix}`
                : `Temporary password for ${secretFlash.email}`}
          </strong>
          <code>{secretFlash.secret}</code>
        </div>
      ) : null}

      <section className="settings-grid polished-settings">
        <Panel title="Your Setup" className="settings-panel span-12" meta={<StatusPill>{user.role}</StatusPill>}>
          <div className="settings-summary">
            <div>
              <p className="eyebrow">Enabled workspace</p>
              <h2>{user.displayName || user.email}</h2>
              <p className="muted">FitOS is tailored from your onboarding choices. Change them any time to show or hide integrations.</p>
            </div>
            <div className="settings-chip-row">
              {usesNutrition ? <StatusPill tone="good">Nutrition</StatusPill> : null}
              {usesTraining ? <StatusPill tone="blue">Training</StatusPill> : null}
              {usesRecovery ? <StatusPill tone="warn">Recovery</StatusPill> : null}
            </div>
          </div>
          <details className="settings-details setup-editor">
            <summary>Edit setup</summary>
            <form className="compact-setup-form" action={saveOnboardingPreferencesAction}>
              <input name="returnTo" type="hidden" value="/settings" />
              <input name="unitSystem" type="hidden" value={user.unitSystem} />
              <input name="timezone" type="hidden" value={user.timezone || "America/New_York"} />

              <fieldset>
                <legend>What FitOS should show you</legend>
                <label>
                  <input name="modules" type="checkbox" value="nutrition" defaultChecked={setupSelections.useCases.includes("nutrition")} />
                  Nutrition logging
                </label>
                <label>
                  <input name="modules" type="checkbox" value="training" defaultChecked={setupSelections.useCases.includes("training")} />
                  Training progression
                </label>
                <label>
                  <input name="modules" type="checkbox" value="recovery" defaultChecked={setupSelections.useCases.includes("recovery")} />
                  Recovery context
                </label>
                <label>
                  <input name="modules" type="checkbox" value="coach" defaultChecked={setupSelections.useCases.includes("coach")} />
                  AI coach
                </label>
              </fieldset>

              <fieldset>
                <legend>Primary wearable or health source</legend>
                <label>
                  <input name="wearableSource" type="radio" value="none" defaultChecked={setupSelections.wearableSource === "none"} />
                  None yet
                </label>
                <label>
                  <input name="wearableSource" type="radio" value="whoop" defaultChecked={setupSelections.wearableSource === "whoop"} />
                  WHOOP
                </label>
                <label>
                  <input name="wearableSource" type="radio" value="oura" defaultChecked={setupSelections.wearableSource === "oura"} />
                  Oura
                </label>
                <label>
                  <input name="wearableSource" type="radio" value="garmin" defaultChecked={setupSelections.wearableSource === "garmin"} />
                  Garmin
                </label>
              </fieldset>

              <fieldset>
                <legend>Workout data</legend>
                <label>
                  <input name="trainingSource" type="radio" value="none" defaultChecked={setupSelections.trainingSource === "none"} />
                  No workout tracking
                </label>
                <label>
                  <input name="trainingSource" type="radio" value="manual" defaultChecked={setupSelections.trainingSource === "manual"} />
                  Manually entering your data
                </label>
                <label>
                  <input name="trainingSource" type="radio" value="hevy" defaultChecked={setupSelections.trainingSource === "hevy"} />
                  Hevy Pro API sync
                </label>
              </fieldset>

              <button type="submit">Save setup</button>
            </form>
          </details>
        </Panel>

        {usesNutrition ? (
          <form id="nutrition-targets" className="panel-card form-stack settings-panel span-12" action={saveNutritionGoalsAction}>
            <input name="returnTo" type="hidden" value="/settings" />
            <input name="unitSystem" type="hidden" value={user.unitSystem} />
            <div className="section-title">
              <div>
                <p className="eyebrow">Personal Targets</p>
                <h2>Nutrition Goals</h2>
              </div>
              <StatusPill tone="good">GPT editable</StatusPill>
            </div>
            <p className="muted">
              These numbers drive the dashboard, nutrition tab, and the shared FitOS Coach action. Change them manually here or ask the GPT to update them from your metrics.
            </p>
            <div className="target-form-grid">
              <label>
                Height ({user.unitSystem === "metric" ? "cm" : "in"})
                <input name="height" type="number" min="1" step="0.1" defaultValue={heightValue} />
              </label>
              <label>
                Weight ({user.unitSystem === "metric" ? "kg" : "lb"})
                <input name="weight" type="number" min="1" step="0.1" defaultValue={weightValue} />
              </label>
              <label>
                Age
                <input name="age" type="number" min="13" max="100" defaultValue={user.age ?? ""} />
              </label>
              <label>
                Activity level
                <select name="activityLevel" defaultValue={user.activityLevel || "moderate"}>
                  {activityOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="target-form-grid macro-target-grid">
              <label>
                Calories
                <input name="calorieGoal" type="number" min="800" max="8000" step="1" defaultValue={user.calorieGoal} required />
              </label>
              <label>
                Protein (g)
                <input name="proteinGoalG" type="number" min="20" max="500" step="1" defaultValue={proteinGoal} required />
              </label>
              <label>
                Carbs (g)
                <input name="carbsGoalG" type="number" min="0" max="1200" step="1" defaultValue={user.carbsGoalG} required />
              </label>
              <label>
                Fat (g)
                <input name="fatGoalG" type="number" min="10" max="400" step="1" defaultValue={user.fatGoalG} required />
              </label>
            </div>
            <button type="submit">Save Nutrition Goals</button>
          </form>
        ) : null}

        <Panel title="Connected Apps" className="settings-panel span-12">
          <div className="settings-list">
            {usesNutrition ? (
              <article className="settings-row">
                <div className="settings-row-main">
                  <span className="material-symbols-outlined" aria-hidden="true">restaurant</span>
                  <div>
                    <strong>Nutrition + GPT logger</strong>
                    <p>Daily totals are stored in FitOS. Meal details stay in the GPT conversation unless you import a CSV.</p>
                  </div>
                </div>
                <StatusPill tone="good">Ready</StatusPill>
              </article>
            ) : null}

            {usesHevy ? (
              <article className="settings-row">
                <div className="settings-row-main">
                  <span className="integration-logo integration-logo-mark integration-logo-invert" aria-hidden="true">
                    <img src="/logos/hevy-dark.png" alt="" />
                  </span>
                  <div>
                    <strong>Hevy Pro API sync</strong>
                    <p>Automatic workout and body measurement sync requires a Hevy Pro API key. Users without Pro should choose manual workout import instead.</p>
                  </div>
                </div>
                <form className="settings-inline-form" action={saveHevyKeyAction}>
                  <input name="apiKey" type="password" placeholder="hv_..." aria-label="Hevy API key" required />
                  <button type="submit">Update Key</button>
                </form>
              </article>
            ) : null}

            {usesManualTraining ? (
              <article className="settings-row">
                <div className="settings-row-main">
                  <span className="material-symbols-outlined" aria-hidden="true">upload_file</span>
                  <div>
                    <strong>Manual workout fallback</strong>
                    <p>Use nutrition and coaching now. CSV/manual workout import can be added here without requiring Hevy Pro.</p>
                  </div>
                </div>
                <StatusPill>Planned</StatusPill>
              </article>
            ) : null}

            {usesWhoop ? (
              <article className="settings-row">
                <div className="settings-row-main">
                  <span className="integration-logo integration-logo-mark" aria-hidden="true">
                    <img src="/logos/whoop-mark.png" alt="" />
                  </span>
                  <div>
                    <strong>WHOOP</strong>
                    <p>Recovery, strain, sleep, HRV, RHR, and body measurement context.</p>
                  </div>
                </div>
                <div className="settings-row-actions">
                  <span className="muted">Last sync: {whoopLastSyncedAt ? displayDateTime(whoopLastSyncedAt) : "Not synced"}</span>
                  <Link className="button secondary" href="/api/whoop/connect">Connect</Link>
                </div>
              </article>
            ) : null}

            {usesAppleHealth ? (
              <article className="settings-row">
                <div className="settings-row-main">
                  <span className="integration-logo" aria-hidden="true">
                    <img src="/logos/apple-health.svg" alt="" />
                  </span>
                  <div>
                    <strong>Apple Health / Apple Watch</strong>
                    <p>Use CSV exports for historical backfill. Hevy Pro is the preferred automatic path for synced body measurements.</p>
                  </div>
                </div>
                <StatusPill tone="blue">CSV</StatusPill>
              </article>
            ) : null}

            {usesOura || usesGarmin ? (
              <article className="settings-row">
                <div className="settings-row-main">
                  <span className="material-symbols-outlined" aria-hidden="true">monitor_heart</span>
                  <div>
                    <strong>{usesOura && usesGarmin ? "Oura + Garmin" : usesOura ? "Oura" : "Garmin"}</strong>
                    <p>OAuth integration is planned. For now, FitOS will keep recovery surfaces lightweight until this source is connected.</p>
                  </div>
                </div>
                <StatusPill>Planned</StatusPill>
              </article>
            ) : null}
          </div>
        </Panel>

        {(usesNutrition || usesWeightImport) ? (
          <Panel title="Data Imports" className="span-12 settings-panel">
            <div className="import-grid">
              {usesNutrition ? (
                <form id="nutrition-import" className="settings-import-form" action={importNutritionCsvAction}>
                  <div>
                    <p className="eyebrow">CSV Import</p>
                    <h3>Nutrition history</h3>
                    <p className="muted">
                      Upload rows with at least <code>date</code>, <code>calories</code>, and <code>protein</code>. Daily duplicates are summed.
                    </p>
                  </div>
                  <label>
                    CSV file
                    <input name="csvFile" type="file" accept=".csv,text/csv" />
                  </label>
                  <label>
                    CSV rows
                    <textarea name="csv" placeholder={"date,meal,calories,protein,carbs,fat\n2026-05-20,Daily total,3000,170,350,80"} />
                  </label>
                  <button type="submit">Import Nutrition</button>
                </form>
              ) : null}

              {usesWeightImport ? (
                <form id="weight-import" className="settings-import-form" action={importWeightCsvAction}>
                  <div>
                    <p className="eyebrow">CSV Import</p>
                    <h3>Weight history</h3>
                    <p className="muted">Paste Renpho, Hevy export, or simple date/weight CSV history to backfill the trend chart.</p>
                  </div>
                  <label>
                    Unit
                    <select name="unit" defaultValue="lb">
                      <option value="lb">Pounds</option>
                      <option value="kg">Kilograms</option>
                    </select>
                  </label>
                  <label>
                    CSV file
                    <input name="csvFile" type="file" accept=".csv,text/csv" />
                  </label>
                  <label>
                    CSV rows
                    <textarea
                      name="csv"
                      placeholder={"Date, Time, Weight(lb),BMI\n5/26/26,12:17:53 PM,193.4,24.2\n\ndate,weight\n2026-05-20,178.4"}
                    />
                  </label>
                  <button type="submit">Import Weight</button>
                </form>
              ) : null}
            </div>
          </Panel>
        ) : null}

        <form className="panel-card form-stack settings-panel span-8" action={saveCoachProfileAction}>
          <div className="section-title">
            <div>
              <p className="eyebrow">AI Coach Memory</p>
              <h2>Coach Profile</h2>
            </div>
          </div>
          <p className="muted">
            This profile is passed to the external coach and can also be updated by the GPT action with a required change reason.
          </p>
          <label>
            Primary goal
            <select name="primaryGoal" defaultValue={coachProfile.primaryGoal}>
              {Object.values(CoachPrimaryGoal).map((goal) => (
                <option key={goal} value={goal}>{goal.replace(/_/g, " ")}</option>
              ))}
            </select>
          </label>
          <label>
            Goal description
            <textarea
              name="goalDescription"
              defaultValue={coachProfile.goalDescription}
              placeholder="Become visibly more muscular and leaner; scale weight is secondary."
            />
          </label>
          <label>
            Current phase
            <input name="currentPhase" defaultValue={coachProfile.currentPhase} placeholder="beginner_recomp" />
          </label>
          <label>
            Priority
            <textarea
              name="priority"
              defaultValue={coachProfile.priority}
              placeholder="Build visible muscle, improve gym performance, keep fat gain controlled."
            />
          </label>
          <label>
            Coach notes
            <textarea
              name="coachNotes"
              defaultValue={coachProfile.coachNotes}
              placeholder="Persistent conclusions and preferences from prior coaching conversations."
            />
          </label>
          <label>
            Change reason
            <input name="changeReason" defaultValue="Updated from FitOS Settings." />
          </label>
          <button type="submit">Save Coach Profile</button>
        </form>

        <Panel title="Coach Profile History" className="span-4 settings-panel" meta={<StatusPill>{coachProfile.updatedBy}</StatusPill>}>
          <div className="table-list">
            <div className="compact-row">
              <span>Last update</span>
              <b>{displayDateTime(coachProfile.updatedAt)}</b>
            </div>
            {coachProfileRevisions.map((revision) => (
              <div className="compact-row" key={revision.id}>
                <span>{revision.updatedBy}</span>
                <b>{revision.changeReason}</b>
              </div>
            ))}
            {!coachProfileRevisions.length ? <p className="muted">No profile revisions yet.</p> : null}
          </div>
        </Panel>

        {isOwner ? (
          <>
            <div className="settings-section-heading span-12">
              <p className="eyebrow">Owner administration</p>
              <h2>Team, GPT OAuth, and infrastructure</h2>
            </div>

            <Panel title="Invite-Only Users" className="span-7 settings-panel" meta={<StatusPill>{users.length} accounts</StatusPill>}>
              <form className="form-stack" action={createUserAction}>
                <div className="two-col">
                  <label>
                    Email
                    <input name="email" type="email" placeholder="friend@example.com" required />
                  </label>
                  <label>
                    Display name
                    <input name="displayName" placeholder="Friend name" />
                  </label>
                  <label>
                    Role
                    <select name="role" defaultValue="member">
                      <option value="member">Member</option>
                      <option value="owner">Owner</option>
                    </select>
                  </label>
                  <label>
                    Unit system
                    <select name="unitSystem" defaultValue="imperial">
                      <option value="imperial">Imperial</option>
                      <option value="metric">Metric</option>
                    </select>
                  </label>
                </div>
                <label>
                  Timezone
                  <input name="timezone" defaultValue="America/New_York" />
                </label>
                <button type="submit">Create User</button>
              </form>

              <div className="table-list">
                {users.map((account) => {
                  const deletionPending = Boolean(account.deletionScheduledFor);
                  const canManage = account.id !== user.id;
                  return (
                    <div className="compact-row user-admin-row" key={account.id}>
                      <span>
                        {account.displayName || account.email}
                        <small className="muted"> {account.role}</small>
                        {deletionPending && account.deletionScheduledFor ? (
                          <small className="muted user-retention-note">Data retained until {displayDateTime(account.deletionScheduledFor)}.</small>
                        ) : null}
                      </span>
                      <b className={deletionPending || account.disabledAt ? "danger-text" : "secondary-text"}>
                        {deletionPending ? "deletion pending" : account.disabledAt ? "disabled" : "active"}
                      </b>
                      {canManage ? (
                        <div className="user-admin-actions">
                          {!account.disabledAt ? (
                            <form action={disableUserAction}>
                              <input name="userId" type="hidden" value={account.id} />
                              <button className="warning" type="submit">Disable</button>
                            </form>
                          ) : null}
                          {deletionPending ? (
                            <form action={restoreUserAction}>
                              <input name="userId" type="hidden" value={account.id} />
                              <button className="secondary" type="submit">Restore</button>
                            </form>
                          ) : (
                            <details className="danger-confirm">
                              <summary>Delete</summary>
                              <div>
                                <p>Disable this account now and keep its data recoverable for 30 days.</p>
                                <form action={scheduleUserDeletionAction}>
                                  <input name="userId" type="hidden" value={account.id} />
                                  <button className="danger" type="submit">Confirm delete</button>
                                </form>
                              </div>
                            </details>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </Panel>

            <Panel title="Beta Waitlist" className="span-5 settings-panel" meta={<StatusPill>{waitlistEntries.length} requests</StatusPill>}>
              <p className="muted">People who requested access from the invite-only signup page.</p>
              <div className="table-list">
                {waitlistEntries.map((entry) => (
                  <div className="compact-row waitlist-row" key={entry.id}>
                    <span>
                      {entry.displayName || entry.email}
                      <small className="muted"> {entry.email}</small>
                    </span>
                    <b className="secondary-text">{entry.status}</b>
                    {entry.note ? <small className="muted waitlist-note">{entry.note}</small> : null}
                    {entry.status === "requested" ? (
                      <form className="waitlist-approve-form" action={approveWaitlistEntryAction}>
                        <input name="entryId" type="hidden" value={entry.id} />
                        <button type="submit">Approve</button>
                      </form>
                    ) : null}
                  </div>
                ))}
                {!waitlistEntries.length ? <p className="muted">No waitlist requests yet.</p> : null}
              </div>
            </Panel>

            <Panel title="Shared GPT Setup" className="span-5 settings-panel" meta={<StatusPill>Onboarding</StatusPill>}>
              <p className="muted">
                FitOS uses this GPT link and OAuth client when a new user activates the AI coach during onboarding.
              </p>
              <form className="form-stack" action={saveSharedGptConfigAction}>
                <label>
                  Shared GPT URL
                  <input
                    name="sharedGptUrl"
                    defaultValue={sharedGptConfig.sharedGptUrl}
                    placeholder="https://chatgpt.com/g/..."
                  />
                </label>
                <label>
                  OAuth client
                  <select name="sharedGptClientId" defaultValue={sharedGptConfig.sharedGptClientId}>
                    <option value="">Newest active OAuth client</option>
                    {oauthClients
                      .filter((client) => !client.revokedAt)
                      .map((client) => (
                        <option key={client.id} value={client.clientId}>
                          {client.name} ({client.clientId})
                        </option>
                      ))}
                  </select>
                </label>
                <button type="submit">Save Shared GPT Setup</button>
              </form>
            </Panel>

            <Panel title="OAuth Clients" className="span-5 settings-panel" meta={<StatusPill>{oauthClients.filter((client) => !client.revokedAt).length} active</StatusPill>}>
              <form className="form-stack" action={createOAuthClientAction}>
                <label>
                  GPT name
                  <input name="name" defaultValue="FitOS Shared GPT" />
                </label>
                <label>
                  GPT ID
                  <input name="gptId" placeholder="g-..." />
                </label>
                <label>
                  Redirect URIs
                  <textarea
                    name="redirectUris"
                    placeholder={"https://chat.openai.com/aip/g-.../oauth/callback\nhttps://chatgpt.com/aip/g-.../oauth/callback"}
                  />
                </label>
                <button type="submit">Create OAuth Client</button>
              </form>

              <div className="table-list">
                {oauthClients.map((client) => (
                  <div className="compact-row" key={client.id}>
                    <span>
                      {client.name}
                      <small className="muted"> {client.clientId}</small>
                    </span>
                    <b className={client.revokedAt ? "danger-text" : "secondary-text"}>{client.revokedAt ? "revoked" : "active"}</b>
                    {!client.revokedAt ? (
                      <div className="settings-row-actions">
                        <form action={rotateOAuthClientSecretAction}>
                          <input name="clientId" type="hidden" value={client.clientId} />
                          <button className="secondary" type="submit">Rotate</button>
                        </form>
                        <form action={revokeOAuthClientAction}>
                          <input name="clientId" type="hidden" value={client.clientId} />
                          <button className="warning" type="submit">Revoke</button>
                        </form>
                      </div>
                    ) : null}
                  </div>
                ))}
                {!oauthClients.length ? <p className="muted">No OAuth clients yet.</p> : null}
              </div>
            </Panel>

            <Panel title="GPT Action Configuration" className="span-7 settings-panel">
              <div className="settings-list">
                <div className="settings-row">
                  <div>
                    <strong>Public HTTPS URL</strong>
                    <code>{baseUrl}</code>
                  </div>
                </div>
                <div className="settings-row">
                  <div>
                    <strong>OAuth endpoints</strong>
                    <code>{isPublicHttps ? `${baseUrl}/api/oauth/authorize` : "https://your-domain.example/api/oauth/authorize"}</code>
                    <code>{isPublicHttps ? `${baseUrl}/api/oauth/token` : "https://your-domain.example/api/oauth/token"}</code>
                  </div>
                </div>
              </div>
              {!isPublicHttps ? (
                <div className="toast error-toast" role="alert">
                  Current APP_BASE_URL is <code>{baseUrl}</code>. The schema uses a placeholder server until you set a public HTTPS URL.
                </div>
              ) : null}
              <details className="settings-details">
                <summary>Shared GPT OAuth schema</summary>
                <pre className="openapi">{sharedGptActionSchema(baseUrl)}</pre>
                <code>Privacy policy URL: {isPublicHttps ? `${baseUrl}/privacy` : "https://your-domain.example/privacy"}</code>
              </details>
            </Panel>

            <Panel title="Scheduled Jobs" className="span-5 settings-panel">
              <p className="muted">Owner-only infrastructure routes. Members do not need these details.</p>
              <div className="table-list">
                <code>POST /api/sync/whoop/daily</code>
                <code>GET /api/sync/whoop/reconcile</code>
                <code>POST /api/sync/hevy/events</code>
                <code>POST /api/recommendations/generate</code>
              </div>
            </Panel>
          </>
        ) : null}
      </section>
    </AppFrame>
  );
}
