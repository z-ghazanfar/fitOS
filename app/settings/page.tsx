import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import {
  importNutritionCsvAction,
  importWeightCsvAction,
  runHevyBackfillAction,
  runWhoopSyncAction,
  saveHevyKeyAction,
} from "@/app/actions";
import { AppFrame } from "@/app/components/app-frame";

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
  await requireUser();
  const baseUrl = process.env.APP_BASE_URL ?? "http://localhost:3000";
  const isPublicHttps = baseUrl.startsWith("https://");

  return (
    <AppFrame active="settings">
      <header className="page-hero">
        <div>
          <p className="eyebrow">FitOS</p>
          <h1>Settings</h1>
          <p className="hero-copy">Connect sources, copy the Custom GPT Action schema, and backfill historical data.</p>
        </div>
        <Link className="button secondary" href="/">
          Overview
        </Link>
      </header>

      <section className="settings-grid">
        <div className="panel">
          <div className="section-title">
            <h2>WHOOP</h2>
          </div>
          <p className="muted">Connect with OAuth once WHOOP env vars are configured.</p>
          <Link className="button" href="/api/whoop/connect">
            Connect WHOOP
          </Link>
        </div>

        <div className="panel form-stack">
          <div className="section-title">
            <h2>Hevy</h2>
          </div>
          <form className="form-stack" action={saveHevyKeyAction}>
            <label>
              Hevy Pro API key
              <input name="apiKey" type="password" placeholder="Paste API key" required />
            </label>
            <button type="submit">Save encrypted key</button>
          </form>
          <form action={runHevyBackfillAction}>
            <button className="secondary" type="submit">Full Hevy backfill</button>
          </form>
        </div>

        <div className="panel">
          <div className="section-title">
            <h2>Custom GPT Action</h2>
          </div>
          <p className="muted">
            ChatGPT cannot call <code>localhost</code>. Expose this app through a public HTTPS URL, set{" "}
            <code>APP_BASE_URL</code> to that URL, restart the app, then paste the schema below into your private GPT.
          </p>
          {!isPublicHttps ? (
            <div className="toast error-toast">
              Current APP_BASE_URL is <code>{baseUrl}</code>. The schema below uses a placeholder server until you set a
              public HTTPS URL.
            </div>
          ) : null}
          <p className="muted">
            In the GPT Action authentication settings, choose <strong>API Key</strong>, auth type{" "}
            <strong>Custom</strong>, header name <code>x-action-secret</code>, and value{" "}
            <code>GPT_ACTION_SECRET</code>.
          </p>
          <pre className="openapi">{actionSchema(baseUrl)}</pre>
          <div className="table-list">
            <code>Privacy policy URL: {isPublicHttps ? `${baseUrl}/privacy` : "https://your-domain.example/privacy"}</code>
          </div>
        </div>

        <div className="panel">
          <div className="section-title">
            <h2>Scheduled jobs</h2>
          </div>
          <p className="muted">
            Configure your host scheduler to call these authenticated routes or use the dashboard buttons:
          </p>
          <div className="table-list">
            <code>POST /api/sync/whoop/daily</code>
            <code>POST /api/sync/hevy/events</code>
            <code>POST /api/recommendations/generate</code>
          </div>
          <form action={runWhoopSyncAction} className="settings-action-row">
            <button type="submit">Backfill WHOOP now</button>
          </form>
        </div>

        <form className="panel form-stack" action={importNutritionCsvAction} encType="multipart/form-data">
          <div className="section-title">
            <h2>Nutrition history</h2>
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
          <button type="submit">Import nutrition history</button>
        </form>

        <form className="panel form-stack" action={importWeightCsvAction} encType="multipart/form-data">
          <div className="section-title">
            <h2>Weight history</h2>
          </div>
          <p className="muted">
            WHOOP exposes current body measurement only, so scheduled WHOOP sync will not create weight trend points.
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
          <button type="submit">Import weight history</button>
        </form>

        <div className="panel">
          <div className="section-title">
            <h2>Apple Health shortcut</h2>
          </div>
          <p className="muted">
            For automatic weight sync, create an iOS Shortcut that finds Weight samples in Apple Health and POSTs them
            here whenever a measurement exists. Use this endpoint with header <code>x-health-sync-secret</code> set to{" "}
            <code>APPLE_HEALTH_SYNC_SECRET</code>.
          </p>
          <div className="table-list">
            <code>POST {baseUrl}/api/actions/weight/log</code>
            <code>{'{"measuredAt":"2026-05-24T12:00:00Z","weight":178.4,"unit":"lb"}'}</code>
            <code>{'{"entries":[{"measuredAt":"2026-05-24T12:00:00Z","weight":178.4,"unit":"lb"}]}'}</code>
          </div>
        </div>
      </section>
    </AppFrame>
  );
}
