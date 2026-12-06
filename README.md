# LASTMILE

**Predictive Medicine Security Network.** Medicine without gaps.

LASTMILE helps a network of health facilities prevent essential medicine stockouts before patients are affected. It forecasts shortages from consumption history, finds safe surplus elsewhere in the network, recommends transfers and purchases, runs them through an approved workflow, and explains every recommendation from the records behind it.

A shortage somewhere doesn't have to mean a shortage everywhere.

## The problem

Facilities run out of essential medicines while the same medicines sit unused, or expire, at other facilities nearby. The usual causes are fragmented stock visibility, reactive ordering, slow approvals, and no shared view of what will run out next. LASTMILE gives administrators one view of the network, a deadline for each intervention, and a controlled way to act.

## What it does

| Module           | Purpose                                                                                                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pulse**        | Network command center: predicted stockouts, life-saving medicine alerts, a prioritized intervention queue, security scores, and data freshness.                                         |
| **Briefing**     | One prioritized list of what needs attention (alerts, deadlines, approvals, delays, procurement, expiry, data quality), with changes since the last review.                              |
| **Network**      | Interactive schematic of facilities, routes, closures, proposed transfers, and transfers in progress, filterable by medicine and facility type, with an optional Sandbox overlay.        |
| **Foresight**    | Stockout forecasts per facility and medicine: demand estimate, expected and pessimistic stockout, safety stock, reorder point, supply counted and not counted, method, and data quality. |
| **Rescue**       | Batches projected to expire unused, and facilities that can use them before expiry.                                                                                                      |
| **Lifeline**     | Constraint-checked redistribution recommendations and the full transfer workflow: submit, approve and reserve, dispatch, receive (including partial receipt and loss), and reconcile.    |
| **Source**       | Procurement recommendations for needs that redistribution does not cover, and a two-person purchase order workflow.                                                                      |
| **Ask Lastmile** | Questions answered by Google Gemini through read-only analytical tools, or by a labelled deterministic summary when Gemini is not configured.                                            |
| **Sandbox**      | Zero Stockout Mission: crisis scenarios played through the same engines, comparing no intervention, redistribution, procurement, and both.                                               |
| **Data**         | Data-quality indicators, CSV export, and validated CSV import of stock counts and consumption history.                                                                                   |
| **Members**      | Invitation-based access with facility-scoped roles.                                                                                                                                      |

Every page under Facilities shows the **Medicine Security Score** for that facility.

## How the intelligence works

All figures come from deterministic services over the database. Gemini only explains them.

- **Demand.** An exponentially weighted mean of observed daily consumption over the last 90 days. Days when stock ran out are treated as a lower bound on demand, not as zero, and days with no record are excluded. When recent demand is clearly above earlier demand, the recent 7-day mean is used so the forecast does not lag a surge. Fewer than 7 observed days gives no forecast at all.
- **Stock and supply.** Usable stock is active, unexpired, unreserved stock that is not on hold. Confirmed purchase orders and approved transfers count as incoming supply. Delayed, overdue, requested, and proposed supply does not. Stale inventory reports are rolled forward by expected demand, with no receipts assumed.
- **Projection.** A day-by-day first-expiry-first-out projection over 28 days gives the expected stockout, units lost to expiry, and unmet demand. A pessimistic projection uses a normal approximation of high demand (about the 10th percentile of stockout time). This is not a calibrated probability.
- **Deadlines.** `latest start = pessimistic stockout - (approval + preparation + transit or supplier lead time + buffer)`. Each component is counted once. A deadline is shown as sufficient, action soon, immediate, missed, or unavailable.
- **Redistribution.** A priority-ordered greedy heuristic, not a proven optimizer, and labelled as such. Priority is `criticality x urgency x (1 + access)`. Every proposal passes one constraint checker. The checker covers:
  - same medicine, strength, and form
  - batch status and shelf life on arrival
  - reservations
  - a current donor report
  - an open route with cold chain where needed
  - the donor keeping its safety stock under pessimistic demand
  - the recipient using the stock before expiry

  A transfer that arrives after the stockout is reported as reducing the shortfall, never as preventing it. Approval re-runs the checks against current records.

- **Procurement.** Orders are sized up to lead-time demand, plus a 30-day cycle, plus safety stock. Confirmed supply and units already requested are subtracted. Proposed transfers are shown separately: each recommendation gives the quantity to order if the transfers are approved and if they are not. A recommendation is flagged as an emergency when normal supply arrives after the stockout.
- **Security score.** Six weighted dimensions:

  | Dimension                 | Weight |
  | ------------------------- | ------ |
  | Coverage                  | 30     |
  | Life-saving availability  | 25     |
  | Replenishment reliability | 15     |
  | Expiry exposure           | 10     |
  | Alternative supply        | 10     |
  | Data quality              | 10     |

  Missing evidence is excluded and reported as assessment coverage. Coverage below 70% makes the score provisional, and below 50% no score is shown. A life-saving medicine needing immediate action raises a separate alert and caps the displayed band.

- **Sandbox.** Scenarios change an in-memory copy of the records. Each strategy is played forward over seeded demand paths, and identical records, scenario, and seed give identical results. Runs are saved with a fingerprint of their starting data. Sandbox never changes operational records.

All thresholds are simulated operational defaults (policy `sim-policy-v1`, score `sim-score-v1`) in `src/domain/policy.ts` and `src/domain/score.ts`. They are not clinical or regulatory standards and need validation before real-world use.

## Architecture

A single Next.js (App Router) application in strict TypeScript, organised as a modular monolith:

```
src/domain/      Pure, framework-free logic: demand, projection, deadlines, redistribution, procurement, score
src/server/      Database access, inventory and transfer services, auth, analytics loaders, Gemini adapter
src/app/         Pages, server actions, and route handlers
src/components/  Interface components
src/seed/        Deterministic simulated network
drizzle/         SQL migrations
tests/           unit (pure logic), integration (real PostgreSQL), e2e (Playwright with the Auth Emulator)
```

**Inventory integrity.**

- Each batch row holds its authoritative balances (on hand, reserved, quarantined).
- Database constraints keep them non-negative and keep commitments within the units on hand.
- Every change also appends to an inventory movement ledger. Updates and deletes on the ledger and the audit log are refused by database triggers.
- Mutations run in short transactions that lock batch rows in ascending id order.
- They carry idempotency keys, so a retry never repeats an effect.
- Approval and reservation are one atomic step.
- Expensive analytics run outside write transactions, and a reconciliation check compares balances with the ledger.

**Access.**

- Firebase Authentication verifies identity. Sessions are HTTP-only cookies created from a fresh ID token and checked for revocation.
- PostgreSQL holds users, memberships, and roles: network administrator, facility administrator, inventory operator, procurement officer, transfer approver, and read-only analyst.
- Every role except network administrator is bound to a facility, and every privileged action is checked on the server.
- A signed-in account has no access until it accepts a single-use, expiring invitation sent to its verified email.
- The person who submits a transfer or requests an order cannot approve or confirm it.
- Operational and simulated exploration records are kept in separate workspaces.

## Technology

Next.js 16, React 19, TypeScript 5.9, Tailwind CSS 4, PostgreSQL 17 (any standard PostgreSQL), Drizzle ORM and migrations, `pg`, Zod, Firebase Authentication (client SDK and Admin SDK), Google Gemini through `@google/genai`, Vitest, fast-check, Playwright with axe-core. Fonts (Manrope, Inter, IBM Plex Mono) are bundled locally.

## Prerequisites

- Node.js 22 or later (developed on Node.js 24) and pnpm 12
- PostgreSQL: Docker (for the included `docker-compose.yml`) or any PostgreSQL 17 database
- For local sign-in and browser tests: the Firebase Auth Emulator, installed with the project as the `firebase-tools` dev dependency. The Firebase CLI documents its own runtime requirements.

## Setup

```bash
pnpm install
cp .env.example .env        # then edit .env
```

Environment variables (see `.env.example`):

| Variable                                                                 | Required     | Purpose                                                              |
| ------------------------------------------------------------------------ | ------------ | -------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                                                      | For Docker   | Password for the local database container                            |
| `DATABASE_URL`                                                           | Yes          | Application database                                                 |
| `TEST_DATABASE_URL`                                                      | For tests    | Separate database whose name ends in `_test`; tests refuse any other |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID`                                        | Yes          | Firebase project id. A `demo-` id means emulator only                |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`       | Real project | Public web app configuration                                         |
| `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST` | Emulator     | Both set to the emulator address, or both empty                      |
| `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`                          | Real project | Server-only service account credentials                              |
| `LASTMILE_SECURE_COOKIES`                                                | Optional     | `false` only for plain-http local development                        |
| `GEMINI_API_KEY`, `GEMINI_MODEL`                                         | Optional     | Server-only Gemini configuration; no default model                   |
| `GEMINI_ENABLED`                                                         | Optional     | `false` turns Gemini off even when it is configured                  |

The application refuses mixed configurations: the emulator works only with a `demo-` project id, and a real project id refuses emulator hosts.

## Database and simulated data

```bash
pnpm db:up        # start PostgreSQL in Docker (skip if you use your own)
pnpm db:migrate   # apply migrations
pnpm db:seed      # load the simulated network into the exploration workspace
```

`pnpm db:seed` loads a fictional district network into the **exploration** workspace. Every record is marked simulated, and the interface labels it as simulated. The network has 12 facilities (a district hub, a district hospital, 2 sub-district hospitals, 3 community health centres, and 5 primary health centres), 20 essential medicines, and 120 days of history. The data is deterministic for a given `--seed` and `--as-of` date.

The seed refuses to run when facilities already exist. With `--allow-existing` it only adds the network alongside existing data, and it never modifies or deletes records.

The seeded situations include rising demand, stockout-censored history, data gaps, a stale facility, near-expiry and expired stock, quarantined stock, an incompatible formulation, closed and slow routes, and a delayed supplier order. The engines find these from the records; nothing in the interface is hard-coded to them.

## Running locally

```bash
pnpm auth:emulator       # terminal 1: Firebase Auth Emulator for the demo- project
pnpm auth:demo-users     # once, after seeding: exploration accounts in the emulator
pnpm dev                 # terminal 2: http://localhost:3000
```

Exploration accounts exist only in the emulator, use the password `lastmile-demo`, and only have access to the simulated workspace:

| Account                            | Role                                 |
| ---------------------------------- | ------------------------------------ |
| `admin@lastmile.demo`              | Network administrator                |
| `analyst@lastmile.demo`            | Read-only analyst                    |
| `dh.operator@lastmile.demo`        | District hospital inventory operator |
| `dh.approver@lastmile.demo`        | District hospital transfer approver  |
| `hub.operator@lastmile.demo`       | Hub inventory operator               |
| `hub.approver@lastmile.demo`       | Hub transfer approver                |
| `riverbend.operator@lastmile.demo` | Riverbend inventory operator         |
| `riverbend.admin@lastmile.demo`    | Riverbend facility administrator     |
| `procurement@lastmile.demo`        | Procurement officer, every facility  |
| `procurement.lead@lastmile.demo`   | Procurement officer, every facility  |

## Using a real Firebase project

1. Create a Firebase project, add a web app, and enable the Email/Password and Google sign-in providers.
2. Put the web app's API key, auth domain, and project id in the `NEXT_PUBLIC_FIREBASE_*` variables, and leave both emulator hosts empty.
3. Create a service account key and put its client email and private key in `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`. Do not commit the key file.
4. Sign up in the application with the first administrator's account and verify its email. Then run:

   ```bash
   pnpm admin:bootstrap --email you@example.org --workspace operational
   ```

   This works only while the workspace has no network administrator. Further people are invited from **Members**.

## Gemini

Ask Lastmile works without Gemini, using a deterministic summary that is labelled as such. To enable Gemini, set `GEMINI_API_KEY` and `GEMINI_MODEL` in `.env`, then check them:

```bash
pnpm ai:check          # confirms the model exists and supports content generation
pnpm ai:check --ping   # also sends one minimal generation request
```

The key stays on the server.

- **Tools:** the model can call only read-only tools that return figures computed by LASTMILE.
- **Limits:** questions are limited per user per minute, tool rounds and the whole request time are bounded, and rate-limit errors are retried once.
- **Fallback:** if Gemini fails, or states figures without consulting the tools, the deterministic summary is shown with the reason.
- **No changes:** the assistant cannot approve, reserve, order, or change anything.

## Testing

```bash
pnpm lint
pnpm typecheck
pnpm test                # unit tests (domain logic, seed, assistant, sandbox)
pnpm test:integration    # real PostgreSQL: inventory invariants, concurrency, transfers, orders, access, imports
pnpm test:e2e            # builds the app, starts the Auth Emulator, seeds the test database, runs Playwright
```

Integration and browser tests rebuild the database named in `TEST_DATABASE_URL`, which must end in `_test`, and never touch `DATABASE_URL`. Browser tests always use the Auth Emulator with a `demo-` project, never call Gemini, and build into `.next-e2e`, whatever your `.env` contains, so a real Firebase or Gemini configuration is never used by tests.

## Production build

```bash
pnpm build
pnpm start
```

A `Dockerfile` is included. `NEXT_PUBLIC_*` values are compiled into the browser bundle, so pass them as build arguments. Server secrets are runtime environment variables only. Run `pnpm db:migrate` against the target database before starting a new version.

## Data assumptions and limitations

- The bundled data is simulated. LASTMILE is not connected to any real facility's inventory.
- Policy thresholds, criticality tiers, the security score, and expiry rules are simulated defaults that need operational and pharmaceutical validation.
- Forecasts use a transparent baseline method. Each forecast page shows a rolling-origin backtest of past fit (mean absolute error, WAPE, and bias over 7-day windows, skipping windows with stockout or missing days). Day-of-week effects, intermittent-demand methods, and backtest-driven model selection are not implemented, and no future accuracy is claimed.
- Redistribution uses a heuristic, not a proven-optimal solver.
- Travel times, transport costs, and supplier lead times are estimates from the records, not live tracking.
- Briefings are generated on request. There is no background monitoring or scheduled job.
- Score history is not stored, so score changes over time are not shown.
- The in-process limit on assistant questions is per server instance.
- Supply-chain decision support only. LASTMILE does not give clinical advice and collects no patient information.
- No regulatory, privacy, or pharmaceutical-distribution compliance is claimed. Deployment in a regulated setting needs its own security, operational, and quality validation.
