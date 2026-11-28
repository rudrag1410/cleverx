# panel-service

Backend for study recruitment: researchers create studies, invite participants, and
participants are paid from the researcher's prepaid balance when they complete a study.

## Run it

Needs Node 20 or newer. No Docker and no local MongoDB needed.

```
npm install
npm run dev          # in-memory MongoDB + sample data + API on http://localhost:4000
npm run dev:large    # the same, plus one customer with 3,000 studies (dev-token-large)
npm test             # Jest, against an in-memory MongoDB
npm run replay       # replays survey-tool traffic against the dev server

cd web && npm install && npm run dev    # dashboard on http://localhost:5173
```

`npm run dev` prints the MongoDB address (connect with mongosh or Compass) and the API
tokens of the researchers in the sample data (`data/seed.ndjson.gz`). The data is
rebuilt on every start.

The in-memory database is much faster than production. To keep the dashboard honest,
the dev server holds back the answer to `GET /api/studies/:id/responses` the way
production does (the more responses, the longer). `npm run dev -- --no-latency` turns
that off. Nothing else is slowed down.

```
curl -H "Authorization: Bearer dev-token-dana" http://localhost:4000/api/studies
```

## Layout

```
src/app.js            builds the Express app (createApp)
src/db.js             opens the MongoDB connection (connect)
src/routes/study.js   all study routes and the survey-tool hooks
src/lib/processes.js  shared business logic and cron jobs
src/lib/handler.js    route wrapper: { ok, data } / { ok: false, error }
src/models/           Mongoose models
scripts/              dev server, data loader, replay tool
data/                 sample data loaded by the dev server
web/                  React dashboard (Vite)
docs/DATA.md          collections and fields other services depend on
docs/mockups/         design for the study page
```

## How it works

1. A researcher creates a study (quota, incentive) and launches it. Launching needs enough
   balance to pay for a full quota.
2. The researcher invites participants. Each invite is a `Response` document.
3. Participants take the survey in an external survey tool. The tool calls our hooks:
   `POST /api/hooks/survey-start` and `POST /api/hooks/survey-complete`.
4. On completion we pay the participant's wallet, charge the researcher's balance and
   write a ledger entry for each. When the quota is reached the study closes itself.

Money is always whole cents. The researcher pays the incentive plus our fee (`src/lib/pricing.js`).

## Production

Four copies of this service run behind a load balancer, against one MongoDB replica
set. Any copy can receive any request, and the cron jobs run on every copy.

## Architecture notes

_Last reviewed: March 2023_

- **Completions are idempotent.** The survey tool retries a hook call when we take more
  than 2 seconds to answer. `survey-complete` ignores an event it has already processed,
  so retries are safe.
- **One response per participant per study.** A unique index on `(study, participant)`
  enforces it; see `src/models/Response.js`.
- **Tenant isolation.** Study routes load the study through `loadOwnStudy`, so a
  researcher only ever sees their own studies and participants.
- **The dashboard list is fast.** `responses.study` is indexed, so per-study numbers are
  index lookups.
- **Errors.** Routes answer HTTP 200 with `{ ok: false, error }` for expected failures.
  Clients read `ok` and `error`, not the status code.

## Conventions

- Plain JavaScript, CommonJS, 4-space indent. No TypeScript.
- Validate everything that comes from a request before it reaches a query.
- New behaviour comes with tests.
