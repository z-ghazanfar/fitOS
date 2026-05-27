import Link from "next/link";
import { IntegrationProvider } from "@prisma/client";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import {
  importNutritionCsvAction,
  importWeightCsvAction,
  runHevyBackfillAction,
  runWhoopSyncAction,
  saveHevyKeyAction,
} from "@/app/actions";
import { AppFrame } from "@/app/components/app-frame";
import { CommandHeader, Panel, StatusPill } from "@/app/components/ui-primitives";

function actionSchema(baseUrl: string) {
  const actionBaseUrl = baseUrl.startsWith("https://")
    ? baseUrl
    : "https://replace-with-your-public-https-domain.example";

  return JSON.stringify(
    {
      openapi: "3.1.0",
      info: { title: "FitOS Nutrition Logger", version: "1.1.0" },
      servers: [{ url: actionBaseUrl }],
      paths: {
        "/api/actions/nutrition/log": {
          post: {
            operationId: "logNutrition",
            summary: "Log a meal or daily nutrition estimate into the private fitness dashboard.",
            description:
              "Save one meal or nutrition estimate. Use the user's local date/time when possible. If the user describes multiple distinct meals, call this operation once per meal.",
            security: [{ ActionSecret: [] }],
            "x-openai-isConsequential": false,
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/NutritionLogRequest",
                  },
                },
              },
            },
            responses: {
              "200": {
                description: "Nutrition log saved.",
                content: {
                  "application/json": {
                    schema: {
                      $ref: "#/components/schemas/NutritionLogResponse",
                    },
                  },
                },
              },
              "401": { description: "Invalid action secret." },
            },
          },
        },
        "/api/actions/nutrition/logs": {
          get: {
            operationId: "listNutritionLogs",
            summary: "List recent nutrition logs so an entry can be updated or deleted.",
            description:
              "Use this before updateNutritionLog or deleteNutritionLog when the user refers to a previous meal without providing a log id. Optional date can be today, yesterday, YYYY-MM-DD, or ISO 8601.",
            security: [{ ActionSecret: [] }],
            "x-openai-isConsequential": false,
            parameters: [
              {
                name: "date",
                in: "query",
                required: false,
                schema: { type: "string" },
                description: "Optional date filter.",
              },
              {
                name: "limit",
                in: "query",
                required: false,
                schema: { type: "integer", minimum: 1, maximum: 50 },
                description: "Maximum logs to return.",
              },
            ],
            responses: {
              "200": {
                description: "Nutrition logs returned.",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/NutritionLogListResponse" },
                  },
                },
              },
              "401": { description: "Invalid action secret." },
            },
          },
        },
        "/api/actions/nutrition/log/{id}": {
          patch: {
            operationId: "updateNutritionLog",
            summary: "Update an existing nutrition log.",
            description:
              "Update only the fields the user wants changed. If the user does not know the id, first call listNutritionLogs.",
            security: [{ ActionSecret: [] }],
            "x-openai-isConsequential": true,
            parameters: [
              {
                name: "id",
                in: "path",
                required: true,
                schema: { type: "string" },
              },
            ],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/NutritionLogUpdateRequest" },
                },
              },
            },
            responses: {
              "200": {
                description: "Nutrition log updated.",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/NutritionLogResponse" },
                  },
                },
              },
              "401": { description: "Invalid action secret." },
              "404": { description: "Log not found." },
            },
          },
          delete: {
            operationId: "deleteNutritionLog",
            summary: "Delete an existing nutrition log.",
            description:
              "Delete one incorrect meal entry. If the user does not know the id, first call listNutritionLogs.",
            security: [{ ActionSecret: [] }],
            "x-openai-isConsequential": true,
            parameters: [
              {
                name: "id",
                in: "path",
                required: true,
                schema: { type: "string" },
              },
            ],
            responses: {
              "200": {
                description: "Nutrition log deleted.",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/NutritionDeleteResponse" },
                  },
                },
              },
              "401": { description: "Invalid action secret." },
              "404": { description: "Log not found." },
            },
          },
        },
      },
      components: {
        schemas: {
          NutritionLogRequest: {
            type: "object",
            required: ["mealText", "calories", "proteinG"],
            properties: {
              mealText: {
                type: "string",
                description: "Plain-language description of the meal or food entry.",
              },
              loggedAt: {
                type: "string",
                description:
                  "When the meal should be logged. Prefer ISO 8601, but plain dates like 2026-05-26 or words like today are accepted.",
              },
              calories: {
                type: "integer",
                minimum: 0,
                description: "Estimated calories for this meal.",
              },
              proteinG: {
                type: "number",
                minimum: 0,
                description: "Estimated protein grams for this meal.",
              },
              carbsG: {
                type: "number",
                minimum: 0,
                description: "Estimated carbohydrate grams, if known.",
              },
              fatG: {
                type: "number",
                minimum: 0,
                description: "Estimated fat grams, if known.",
              },
              confidence: {
                type: "number",
                minimum: 0,
                maximum: 1,
                description: "Confidence in the estimate from 0 to 1.",
              },
              notes: {
                type: "string",
                description: "Any uncertainty, assumptions, or useful context.",
              },
            },
            additionalProperties: false,
          },
          NutritionLogUpdateRequest: {
            type: "object",
            properties: {
              mealText: { type: "string" },
              loggedAt: { type: "string" },
              calories: { type: "integer", minimum: 0 },
              proteinG: { type: "number", minimum: 0 },
              carbsG: { type: "number", minimum: 0 },
              fatG: { type: "number", minimum: 0 },
              confidence: { type: "number", minimum: 0, maximum: 1 },
              notes: { type: "string" },
            },
            additionalProperties: false,
          },
          NutritionLogListResponse: {
            type: "object",
            properties: {
              ok: { type: "boolean" },
              logs: {
                type: "array",
                items: { type: "object", additionalProperties: true },
              },
            },
            additionalProperties: true,
          },
          NutritionDeleteResponse: {
            type: "object",
            properties: {
              ok: { type: "boolean" },
              deletedId: { type: "string" },
              daily: { type: "object", additionalProperties: true },
            },
            additionalProperties: true,
          },
          NutritionLogResponse: {
            type: "object",
            properties: {
              ok: { type: "boolean" },
              daily: { type: "object", additionalProperties: true },
            },
            additionalProperties: true,
          },
        },
        securitySchemes: {
          ActionSecret: {
            type: "apiKey",
            in: "header",
            name: "x-action-secret",
          },
        },
      },
    },
    null,
    2,
  );
}

export default async function SettingsPage() {
  const user = await requireUser();
  const baseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  const isPublicHttps = baseUrl.startsWith("https://");
  const [integrations, syncStates] = await Promise.all([
    prisma.integrationToken.findMany({ where: { userId: user.id } }),
    prisma.syncState.findMany({ where: { userId: user.id } }),
  ]);
  const connected = new Set(integrations.map((integration) => integration.provider));
  const syncByProvider = new Map(syncStates.map((state) => [state.provider, state]));

  return (
    <AppFrame active="settings">
      <CommandHeader eyebrow="FitOS" title="Command Center">
        <Link className="button secondary" href="/">
          Overview
        </Link>
      </CommandHeader>

      <section className="settings-grid">
        <Panel title="Integration Status" className="settings-panel span-8" meta={<StatusPill>Data pipelines</StatusPill>}>
          <div className="two-col">
            <article className="integration-card">
              <header>
                <span className="integration-icon material-symbols-outlined" aria-hidden="true">bolt</span>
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
                <b>{syncByProvider.get(IntegrationProvider.WHOOP)?.lastSyncedAt?.toLocaleString("en-US") ?? "Not synced"}</b>
              </div>
              <Link className="button secondary" href="/api/whoop/connect">Connect WHOOP</Link>
            </article>

            <article className="integration-card">
              <header>
                <span className="integration-icon material-symbols-outlined" aria-hidden="true">fitness_center</span>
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
              <span className="integration-icon material-symbols-outlined danger-text" aria-hidden="true">favorite</span>
              <div>
                <strong>Apple Health / Renpho Weight</strong>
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
              Action auth header
              <div className="code-block">x-action-secret</div>
            </label>
            {!isPublicHttps ? (
              <div className="toast error-toast" role="alert">
                Current APP_BASE_URL is <code>{baseUrl}</code>. The schema uses a placeholder server until you set a public HTTPS URL.
              </div>
            ) : null}
          </Panel>

          <Panel title="GPT Action Config" className="settings-panel">
            <p className="muted">
              Copy this OpenAPI schema into your private GPT. Use API Key authentication with header <code>x-action-secret</code>.
            </p>
            <pre className="openapi">{actionSchema(baseUrl)}</pre>
            <code>Privacy policy URL: {isPublicHttps ? `${baseUrl}/privacy` : "https://your-domain.example/privacy"}</code>
          </Panel>
        </aside>

        <Panel title="Data Pipeline Actions" className="span-8 settings-panel">
          <div className="four-col">
            <form action={runHevyBackfillAction}>
              <button className="pipeline-card" type="submit">
                <span className="material-symbols-outlined" aria-hidden="true">history</span>
                Full Hevy Backfill
              </button>
            </form>
            <form action={runWhoopSyncAction}>
              <button className="pipeline-card" type="submit">
                <span className="material-symbols-outlined" aria-hidden="true">update</span>
                WHOOP Backfill
              </button>
            </form>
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

        <Panel title="Scheduled Jobs" className="span-4 settings-panel">
          <p className="muted">Configure your host scheduler to call authenticated sync routes or use the dashboard buttons.</p>
          <div className="table-list">
            <code>POST /api/sync/whoop/daily</code>
            <code>POST /api/sync/hevy/events</code>
            <code>POST /api/recommendations/generate</code>
          </div>
        </Panel>

        <form id="nutrition-import" className="panel-card form-stack settings-panel span-6" action={importNutritionCsvAction} encType="multipart/form-data">
          <div className="section-title">
            <div>
              <p className="eyebrow">CSV Import</p>
              <h2>Nutrition history</h2>
            </div>
          </div>
          <p className="muted">
            Upload a CSV with at least <code>date</code>, <code>calories</code>, and <code>protein</code>. Optional columns:
            <code>meal</code>, <code>carbs</code>, <code>fat</code>.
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

        <form id="weight-import" className="panel-card form-stack settings-panel span-6" action={importWeightCsvAction} encType="multipart/form-data">
          <div className="section-title">
            <div>
              <p className="eyebrow">CSV Import</p>
              <h2>Weight history</h2>
            </div>
          </div>
          <p className="muted">
            Paste Apple Health or Renpho history as CSV to backfill the trend chart.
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
