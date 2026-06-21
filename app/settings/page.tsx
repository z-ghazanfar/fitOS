import Link from "next/link";
import { cookies } from "next/headers";
import { CoachPrimaryGoal, IntegrationProvider } from "@prisma/client";
import { getCoachProfileWithRevisions } from "@/lib/ai/coach-profile";
import { requireUser } from "@/lib/auth/session";
import { oauthScopes } from "@/lib/auth/oauth";
import { prisma } from "@/lib/prisma";
import {
  createOAuthClientAction,
  createShortcutTokenAction,
  createUserAction,
  disableUserAction,
  importNutritionCsvAction,
  importWeightCsvAction,
  revokeOAuthClientAction,
  revokeShortcutTokenAction,
  rotateOAuthClientSecretAction,
  saveCoachProfileAction,
  saveHevyKeyAction,
} from "@/app/actions";
import { AppFrame } from "@/app/components/app-frame";
import { CommandHeader, Panel, StatusPill } from "@/app/components/ui-primitives";
import { displayDateTime } from "@/lib/dates";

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
            "x-openai-isConsequential": true,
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

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const baseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  const isPublicHttps = baseUrl.startsWith("https://");
  const isOwner = user.role === "owner";
  const cookieStore = await cookies();
  const secretFlash = parseSecretFlash(cookieStore.get("fitos_settings_secret_flash")?.value);
  const [integrations, syncStates, coachProfileResult, oauthClients, shortcutTokens, users] = await Promise.all([
    prisma.integrationToken.findMany({ where: { userId: user.id } }),
    prisma.syncState.findMany({ where: { userId: user.id } }),
    getCoachProfileWithRevisions(user.id),
    isOwner
      ? prisma.oAuthClient.findMany({ orderBy: { createdAt: "desc" } })
      : Promise.resolve([]),
    prisma.shortcutToken.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }),
    isOwner
      ? prisma.user.findMany({ orderBy: { createdAt: "asc" } })
      : Promise.resolve([]),
  ]);
  const connected = new Set(integrations.map((integration) => integration.provider));
  const syncByProvider = new Map(syncStates.map((state) => [state.provider, state]));
  const whoopLastSyncedAt = syncByProvider.get(IntegrationProvider.WHOOP)?.lastSyncedAt;
  const { profile: coachProfile, revisions: coachProfileRevisions } = coachProfileResult;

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

      <section className="settings-grid">
        <Panel title="Integration Status" className="settings-panel span-8" meta={<StatusPill>Data pipelines</StatusPill>}>
          <div className="two-col">
            <article className="integration-card">
              <header>
                <span className="integration-logo" aria-hidden="true">
                  <img src="/logos/whoop.svg" alt="" />
                </span>
                <div>
                  <strong>WHOOP</strong>
                  <p className={connected.has(IntegrationProvider.WHOOP) ? "secondary-text" : "muted"}>
                    {connected.has(IntegrationProvider.WHOOP) ? "Connected" : "OAuth required"}
                  </p>
                </div>
              </header>
              <p>Syncs strain, recovery, sleep, HRV, RHR, and body measurements.</p>
              <div className="compact-row">
                <span>Last sync</span>
                <b>{whoopLastSyncedAt ? displayDateTime(whoopLastSyncedAt) : "Not synced"}</b>
              </div>
              <Link className="button secondary" href="/api/whoop/connect">Connect WHOOP</Link>
            </article>

            <article className="integration-card">
              <header>
                <span className="integration-logo" aria-hidden="true">
                  <img src="/logos/hevy.svg" alt="" />
                </span>
                <div>
                  <strong>Hevy</strong>
                  <p className={connected.has(IntegrationProvider.HEVY) ? "secondary-text" : "primary-text"}>
                    {connected.has(IntegrationProvider.HEVY) ? "Connected" : "API required"}
                  </p>
                </div>
              </header>
              <form className="form-stack" action={saveHevyKeyAction}>
                <label>
                  API key
                  <input name="apiKey" type="password" placeholder="hv_..." required />
                </label>
                <button type="submit">Update Key</button>
              </form>
            </article>
          </div>

          <article className="integration-card">
            <header>
              <span className="integration-logo" aria-hidden="true">
                <img src="/logos/apple-health.svg" alt="" />
              </span>
              <div>
                <strong>Apple Health</strong>
                <p className="muted">CSV and iOS Shortcut bridge</p>
              </div>
            </header>
            <p>
              WHOOP exposes current body measurement only. Use CSV imports or the Apple Health shortcut endpoint to keep
              bodyweight trend data current.
            </p>
            <div className="table-list">
              <code>POST {baseUrl}/api/actions/weight/log</code>
              <code>{'{"measuredAt":"2026-05-24T12:00:00Z","weight":178.4,"unit":"lb"}'}</code>
              <code>{'{"entries":[{"measuredAt":"2026-05-24T12:00:00Z","weight":178.4,"unit":"lb"}]}'}</code>
            </div>
          </article>
        </Panel>

        <aside className="span-4 settings-panel">
          <Panel title="App Identity" className="settings-panel">
            <label>
              Public HTTPS URL
              <div className="code-block">{baseUrl}</div>
            </label>
            <label>
              OAuth authorize URL
              <div className="code-block">{isPublicHttps ? `${baseUrl}/api/oauth/authorize` : "https://your-domain.example/api/oauth/authorize"}</div>
            </label>
            <label>
              OAuth token URL
              <div className="code-block">{isPublicHttps ? `${baseUrl}/api/oauth/token` : "https://your-domain.example/api/oauth/token"}</div>
            </label>
            {!isPublicHttps ? (
              <div className="toast error-toast" role="alert">
                Current APP_BASE_URL is <code>{baseUrl}</code>. The schema uses a placeholder server until you set a public HTTPS URL.
              </div>
            ) : null}
          </Panel>

          <Panel title="Shared GPT OAuth Schema" className="settings-panel">
            <p className="muted">
              Copy this OpenAPI schema into one shared FitOS GPT. Configure OAuth with the client ID and secret from the owner panel.
            </p>
            <pre className="openapi">{sharedGptActionSchema(baseUrl)}</pre>
            <code>Privacy policy URL: {isPublicHttps ? `${baseUrl}/privacy` : "https://your-domain.example/privacy"}</code>
          </Panel>

          {isOwner ? (
            <Panel title="OAuth Clients" className="settings-panel" meta={<StatusPill>{oauthClients.filter((client) => !client.revokedAt).length} active</StatusPill>}>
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
                  <div className="integration-card" key={client.id}>
                    <header>
                      <div>
                        <strong>{client.name}</strong>
                        <p className={client.revokedAt ? "danger-text" : "secondary-text"}>{client.revokedAt ? "Revoked" : "Active"}</p>
                      </div>
                    </header>
                    <code>{client.clientId}</code>
                    <div className="table-list">
                      {client.redirectUris.map((uri) => <code key={uri}>{uri}</code>)}
                    </div>
                    {!client.revokedAt ? (
                      <div className="compact-row">
                        <form action={rotateOAuthClientSecretAction}>
                          <input name="clientId" type="hidden" value={client.clientId} />
                          <button className="secondary" type="submit">Rotate Secret</button>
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
          ) : null}
        </aside>

        <Panel title="Data Pipeline Actions" className="span-8 settings-panel">
          <div className="three-col">
            <a className="pipeline-card" href="#nutrition-import">
              <span className="material-symbols-outlined" aria-hidden="true">upload_file</span>
              Import Nutrition CSV
            </a>
            <a className="pipeline-card" href="#weight-import">
              <span className="material-symbols-outlined" aria-hidden="true">scale</span>
              Import Weight CSV
            </a>
          </div>
        </Panel>

        {isOwner ? (
          <Panel title="Invite-Only Users" className="span-8 settings-panel" meta={<StatusPill>{users.length} accounts</StatusPill>}>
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
              {users.map((account) => (
                <div className="compact-row" key={account.id}>
                  <span>
                    {account.displayName || account.email}
                    <small className="muted"> {account.role}</small>
                  </span>
                  <b className={account.disabledAt ? "danger-text" : "secondary-text"}>{account.disabledAt ? "disabled" : "active"}</b>
                  {account.id !== user.id && !account.disabledAt ? (
                    <form action={disableUserAction}>
                      <input name="userId" type="hidden" value={account.id} />
                      <button className="warning" type="submit">Disable</button>
                    </form>
                  ) : null}
                </div>
              ))}
            </div>
          </Panel>
        ) : null}

        <Panel title="Apple Health Shortcut Tokens" className="span-4 settings-panel">
          <p className="muted">
            Use a per-user token in the <code>x-health-sync-token</code> header for iOS Shortcuts weight sync.
          </p>
          <form className="form-stack" action={createShortcutTokenAction}>
            <label>
              Token name
              <input name="name" defaultValue="Apple Health Shortcut" />
            </label>
            <button type="submit">Create Shortcut Token</button>
          </form>
          <div className="table-list">
            {shortcutTokens.map((token) => (
              <div className="compact-row" key={token.id}>
                <span>{token.name}</span>
                <code>{token.tokenPrefix}...</code>
                <b className={token.revokedAt ? "danger-text" : "secondary-text"}>{token.revokedAt ? "revoked" : "active"}</b>
                {!token.revokedAt ? (
                  <form action={revokeShortcutTokenAction}>
                    <input name="tokenId" type="hidden" value={token.id} />
                    <button className="warning" type="submit">Revoke</button>
                  </form>
                ) : null}
              </div>
            ))}
            {!shortcutTokens.length ? <p className="muted">No shortcut tokens yet.</p> : null}
          </div>
        </Panel>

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

        <Panel title="Scheduled Jobs" className="span-4 settings-panel">
          <p className="muted">Configure your host scheduler to call authenticated sync routes, or use Sync Status in the sidebar.</p>
          <div className="table-list">
            <code>POST /api/sync/whoop/daily</code>
            <code>GET /api/sync/whoop/reconcile</code>
            <code>POST /api/sync/hevy/events</code>
            <code>POST /api/recommendations/generate</code>
          </div>
        </Panel>

        <form id="nutrition-import" className="panel-card form-stack settings-panel span-6" action={importNutritionCsvAction}>
          <div className="section-title">
            <div>
              <p className="eyebrow">CSV Import</p>
              <h2>Nutrition history</h2>
            </div>
          </div>
          <p className="muted">
            Upload a CSV with at least <code>date</code>, <code>calories</code>, and <code>protein</code>. Optional
            <code>carbs</code> and <code>fat</code> columns are included in daily totals. Multiple rows on the same date are summed.
          </p>
          <label>
            CSV file
            <input name="csvFile" type="file" accept=".csv,text/csv" />
          </label>
          <label>
            CSV rows
            <textarea name="csv" placeholder={"date,meal,calories,protein,carbs,fat\n2026-05-20,Daily total,3000,170,350,80"} />
          </label>
          <button type="submit">Import Nutrition History</button>
        </form>

        <form id="weight-import" className="panel-card form-stack settings-panel span-6" action={importWeightCsvAction}>
          <div className="section-title">
            <div>
              <p className="eyebrow">CSV Import</p>
              <h2>Weight history</h2>
            </div>
          </div>
          <p className="muted">
            Paste Apple Health history as CSV to backfill the trend chart.
          </p>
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
          <button type="submit">Import Weight History</button>
        </form>
      </section>
    </AppFrame>
  );
}
