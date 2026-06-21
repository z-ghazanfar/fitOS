# FitOS

Private Next.js operating system for WHOOP, Hevy, daily nutrition totals from a Custom GPT Action, weight trends, and read-only progressive-overload recommendations.

## What is implemented

- Invite-only multi-user login with signed HTTP-only session cookie and owner-managed accounts.
- Google sign-in that links to invited users by email, with optional public signup.
- Shared Custom GPT OAuth flow for per-user GPT Action access.
- Postgres schema through Prisma, with `user_id` on core tables for later multi-user expansion.
- Encrypted storage for WHOOP OAuth tokens and Hevy API key using AES-256-GCM.
- WHOOP OAuth connect flow, daily body measurement sync, recent recovery/cycle sync, and signed webhook receiver.
- Hevy Pro API key storage, full workout backfill, incremental workout event sync, and set-level workout storage.
- Daily nutrition total endpoint for the shared Custom GPT Action: `PUT /api/actions/nutrition/day`.
- Read-only nutrition detail page at `/nutrition`; corrections happen through the Custom GPT Action.
- OAuth-secured GPT actions for reading and overwriting daily totals.
- OAuth-secured AI coach endpoints for fitness snapshots, progression, recovery/training load, and compact workout history.
- Persistent AI coach profile for goal, phase, priorities, notes, and revision history.
- Nutrition CSV import for historical calories and macros.
- Apple Health / Shortcuts weight endpoint at `POST /api/actions/weight/log`.
- Dashboard trend views for calories/protein, weight, WHOOP context, recent Hevy workouts, and next-session targets.
- Double-progression recommendation engine, read-only toward Hevy.

## Local setup

1. Install dependencies:

```bash
npm install
```

2. Create `.env` from `.env.example` and fill secrets:

```bash
cp .env.example .env
openssl rand -base64 32
```

Use the generated value for `APP_ENCRYPTION_KEY_BASE64`. Set long random values for `SESSION_SECRET` and `INTERNAL_API_SECRET`.
GPT OAuth clients and Apple Health Shortcut tokens are created from `/settings`; do not use shared static GPT action keys.

3. Start Postgres:

```bash
docker compose up -d
```

4. Create tables and seed the owner account:

```bash
npm run prisma:push
npm run seed
```

5. Run the app:

```bash
npm run dev
```

Open `http://localhost:3000` and sign in with `INITIAL_USER_EMAIL` / `INITIAL_USER_PASSWORD`. The seeded account is the owner account.

The app routes are:

- `/` for the overview dashboard.
- `/training` for Hevy workouts, recommendations, and progression.
- `/nutrition` for daily macro totals, trends, and nutrition CSV import.
- `/recovery` for WHOOP recovery/strain and weight history import.
- `/settings` for integrations and the Custom GPT Action schema.

## User login and Google sign-in

FitOS keeps its own signed session cookie. Users can sign in with email/password or with Google. Google sign-in links to an existing invited FitOS user when the Google email matches the FitOS email.

For production, create a Google OAuth client and add this authorized redirect URI:

```text
https://fit-os-nu.vercel.app/api/auth/google/callback
```

For local development, add:

```text
http://localhost:3000/api/auth/google/callback
```

Set these environment variables:

```text
GOOGLE_CLIENT_ID="..."
GOOGLE_CLIENT_SECRET="..."
```

By default, FitOS remains invite-only. To allow new users to create accounts with Google or email/password, set:

```text
ALLOW_PUBLIC_SIGNUPS="true"
```

For the initial 5-15 user rollout, leave public signups disabled and create users from `/settings`. Invited users can then sign in with Google if their Google email matches their FitOS account email.

## Integrations

### WHOOP

Create a WHOOP developer app and set:

- `WHOOP_CLIENT_ID`
- `WHOOP_CLIENT_SECRET`
- `WHOOP_REDIRECT_URI`

For local development, the redirect URI should match `http://localhost:3000/api/whoop/callback`. For production, use your HTTPS domain. Then visit `/settings` and click `Connect WHOOP`.
The OAuth flow requests the `offline` scope so FitOS receives a refresh token. If WHOOP was connected before this scope was added, reconnect WHOOP once from `/settings` so future syncs can refresh the access token automatically.

WHOOP webhooks should point to:

```text
POST https://your-domain.com/api/whoop/webhook
```

Webhook events are stored, de-duplicated by `trace_id`, and reconciled by re-fetching the recent WHOOP window. Keep the daily reconciliation job enabled as a backstop because webhook delivery can be missed or arrive before related recovery data has finished processing.

### Hevy

Get your Hevy Pro API key, then paste it into `/settings`. Use the sidebar Sync Status button to sync connected services.

### Shared Custom GPT Action with OAuth

In `/settings`, create an OAuth client for your shared FitOS GPT. Use the GPT ID so FitOS registers both ChatGPT callback URLs:

ChatGPT cannot call `localhost`. Before pasting the schema into the GPT builder, expose the app at a public HTTPS URL and set:

```text
APP_BASE_URL="https://your-public-domain.example"
```

For local testing, a tunnel such as ngrok or Cloudflare Tunnel can provide this URL. Restart the app after changing `APP_BASE_URL`.

In the GPT Action builder, paste the shared OpenAPI schema from `/settings` and configure OAuth:

```text
Authentication: OAuth
Authorization URL: https://your-domain.example/api/oauth/authorize
Token URL: https://your-domain.example/api/oauth/token
Client ID: copied from /settings
Client secret: shown once after client creation or rotation
Privacy policy: https://your-public-domain.example/privacy
```

When a user opens the shared GPT, ChatGPT should prompt them to sign in to FitOS. GPT Action calls then carry a per-user OAuth bearer token, and FitOS scopes requests to that signed-in user only.

Have the GPT call the nutrition action whenever you log food. Keep the meal breakdown in ChatGPT, update the conversational running total, and send the full current daily total to FitOS.
For daily total updates, send:

- `date` (optional, defaults to today in `America/New_York`)
- `calories`
- `proteinG`
- `carbsG`
- `fatG`

### AI coach action

The shared OAuth schema also includes the AI coach action. The coach action is read-only except for profile updates and `POST /api/ai/sync-latest`, which refreshes connected sources before analysis. The core endpoints are:

- `GET /api/ai/coach-report?window=30|60|90` for the primary coaching context using profile, gym performance inputs, recovery, calories, protein, and weight trends.
- `GET /api/ai/coach-profile` for the stored coaching goal, phase, priorities, notes, and recent revisions.
- `PUT /api/ai/coach-profile` for GPT-updated coach memory after discussing a profile change with you. This requires `changeReason` and creates a revision record.
- `GET /api/ai/snapshot` for latest readiness, training, nutrition, weight, and sync freshness.
- `GET /api/ai/progression?window=30|60|90` for objective exercise performance summaries, including estimated 1RM, volume, frequency, recent sessions, and per-workout context.
- `GET /api/ai/recovery-training?window=30|90` for recovery, strain, sleep, fueling, bodyweight, and fatigue context.
- `GET /api/ai/workouts?days=90` for compact recent workout/set history.

Use `coach-report` first for questions like whether training is progressing, what changed recently, whether recovery is limiting performance, or whether calories/protein match your current goal. FitOS provides structured measurements and compact trend inputs; the external AI is responsible for the coaching interpretation and can update the coach profile when you explicitly work through a goal change.

### Apple Health weight sync

WHOOP only exposes the current body measurement, not a dated bodyweight history. The app stores WHOOP body measurement context on `WhoopDailyMetric`, but it does not create bodyweight trend points from scheduled WHOOP sync because that can duplicate a stale weight across multiple days.

Apple Health data is not available through a normal web API. For automatic bodyweight sync without an iOS app, create an iOS Shortcut:

1. Use `Find Health Samples` for `Weight`.
2. Filter by date for a daily sync, or export all samples for a backfill.
3. Use `Get Contents of URL` with:

```text
POST https://your-domain.com/api/actions/weight/log
Header: x-health-sync-token: token shown once from /settings
Body JSON:
{"measuredAt":"2026-05-24T12:00:00Z","weight":178.4,"unit":"lb"}
```

For a batch backfill, send:

```json
{
  "entries": [
    { "measuredAt": "2026-05-20T12:00:00Z", "weight": 178.4, "unit": "lb" },
    { "measuredAt": "2026-05-21T12:00:00Z", "weight": 178.8, "unit": "lb" }
  ]
}
```

You can also paste Apple Health weight history into the dashboard importer. It accepts simple rows:

```csv
date,weight
2026-05-20,196.4
```

or an Apple Health export with date and time columns:

```csv
Date, Time, Weight(lb),BMI
5/26/26,12:17:53 PM,193.4,24.2
```

If the export has repeated samples on the same day, the importer keeps the latest sample for that day.

## Scheduled jobs

For cloud hosting, run these on a scheduler with header `x-internal-secret: INTERNAL_API_SECRET`:

```text
POST /api/sync/whoop/daily
GET or POST /api/sync/whoop/reconcile
POST /api/sync/hevy/events
POST /api/recommendations/generate
```

The combined route is:

```text
GET or POST /api/sync/all?force=1&days=30
```

This repo includes `vercel.json` with daily Vercel Cron jobs. Cron requests use `CRON_SECRET`/`INTERNAL_API_SECRET` and batch over active users with connected integrations. Session-triggered `/api/sync/all` syncs only the signed-in user.

Good defaults outside Vercel Hobby:

- WHOOP daily: once per day after waking.
- WHOOP webhook reconcile: once per day as a retry/backstop for pending webhook events.
- Hevy events: every 2-4 hours.
- Recommendations: after every Hevy sync.

## Verification

The current scaffold has been checked with:

```bash
npm run prisma:generate
npm run build
```

## Notes

- This app stores sensitive health and fitness data. Deploy behind HTTPS only.
- Do not commit `.env`.
- Do not configure GPT Actions with shared static API keys for user data; use the OAuth client flow from `/settings`.
- The current WHOOP webhook route records webhook metadata; the scheduled WHOOP daily sync does the actual metrics fetch.
- The recommendation engine is intentionally conservative and read-only. It does not modify Hevy routines.
