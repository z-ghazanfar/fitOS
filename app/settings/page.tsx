import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { importWeightCsvAction, saveHevyKeyAction } from "@/app/actions";

function actionSchema(baseUrl: string) {
  const actionBaseUrl = baseUrl.startsWith("https://")
    ? baseUrl
    : "https://replace-with-your-public-https-domain.example";

  return JSON.stringify(
    {
      openapi: "3.1.0",
      info: { title: "Fitness Dashboard Nutrition Logger", version: "1.0.0" },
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
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <h1>Settings</h1>
          <p>Connect sources and copy the Custom GPT Action schema.</p>
        </div>
        <Link className="button secondary" href="/">
          Dashboard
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

        <form className="panel form-stack" action={saveHevyKeyAction}>
          <div className="section-title">
            <h2>Hevy</h2>
          </div>
          <label>
            Hevy Pro API key
            <input name="apiKey" type="password" placeholder="Paste API key" required />
          </label>
          <button type="submit">Save encrypted key</button>
        </form>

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
        </div>

        <form className="panel form-stack" action={importWeightCsvAction}>
          <div className="section-title">
            <h2>Weight history</h2>
          </div>
          <p className="muted">
            WHOOP exposes current body measurement only. Paste Apple Health or Renpho history as CSV to backfill the
            trend chart.
          </p>
          <label>
            Unit
            <select name="unit" defaultValue="lb">
              <option value="lb">Pounds</option>
              <option value="kg">Kilograms</option>
            </select>
          </label>
          <label>
            CSV rows
            <textarea name="csv" placeholder={"date,weight\n2026-05-20,178.4\n2026-05-21,178.8"} required />
          </label>
          <button type="submit">Import weight history</button>
        </form>

        <div className="panel">
          <div className="section-title">
            <h2>Apple Health shortcut</h2>
          </div>
          <p className="muted">
            For automatic weight sync, create an iOS Shortcut that finds Weight samples in Apple Health and POSTs them
            here. Use this endpoint with header <code>x-health-sync-secret</code> set to{" "}
            <code>APPLE_HEALTH_SYNC_SECRET</code>.
          </p>
          <div className="table-list">
            <code>POST {baseUrl}/api/actions/weight/log</code>
            <code>{'{"measuredAt":"2026-05-24T12:00:00Z","weight":178.4,"unit":"lb"}'}</code>
            <code>{'{"entries":[{"measuredAt":"2026-05-24T12:00:00Z","weight":178.4,"unit":"lb"}]}'}</code>
          </div>
        </div>
      </section>
    </main>
  );
}
