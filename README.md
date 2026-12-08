<p align="center"><img src="public/brand/lastmile-logo.svg" alt="LASTMILE, Predictive Medicine Security Network" width="360"></p>

# LASTMILE

**Medicine without gaps.** Predictive Medicine Security Network.

**Live application:** https://lastmile-health.vercel.app (choose **Explore LASTMILE** to tour a simulated network without an account)

LASTMILE helps a district health network prevent essential medicine stockouts before patients are affected. It forecasts shortages at every facility from its own consumption history, finds safe surplus elsewhere in the network, rescues stock that would otherwise expire, plans the procurement that remains, runs every transfer and order through an approved human workflow, and explains each recommendation from the records behind it.

## Challenge

**Selected challenge:** The Last-Mile Healthcare Crisis: Preventing Essential Medicine Stockouts Before They Happen.

**Problem.** Facilities run out of essential medicines while the same medicines sit unused, or expire, at facilities nearby. The causes are fragmented stock visibility, reactive ordering, slow approvals, and no shared view of what will run out next, and the smallest, most remote facilities are hit first.

**Primary persona.** A district healthcare supply-chain administrator who coordinates essential medicine availability across a district warehouse, hospitals, community health centres, and primary health centres, and has to decide each day where to intervene first.

**Supporting personas** (each a role in LASTMILE, bound to one facility unless network-wide):

| Role                   | Typical work in LASTMILE                                                         |
| ---------------------- | -------------------------------------------------------------------------------- |
| Network administrator  | Sets up the network, policy, and access; sees and acts across all facilities     |
| Facility administrator | Manages one facility's people and transfer requests                              |
| Inventory operator     | Records receipts, dispensing, counts, holds; dispatches and receives transfers   |
| Transfer approver      | Approves transfers out of their facility (never their own submissions)           |
| Procurement officer    | Plans orders and confirms them (a second officer must confirm what one requests) |
| Read-only analyst      | Reviews forecasts, plans, and reports                                            |

**How LASTMILE meets the challenge.**

| Challenge capability                 | Where it is in LASTMILE                 | What it does                                                                                                                                                           |
| ------------------------------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Predictive stockout intelligence  | Pulse, Foresight, Briefing              | Per-facility demand forecasts with adaptive method selection, expected and pessimistic stockout dates, intervention deadlines, and a prioritized queue                 |
| 2. Medicine expiry intelligence      | Rescue, Foresight                       | First-expiry-first-out projection of units that will expire unused, and transfers that move them to facilities able to use them in time                                |
| 3. Smart resource redistribution     | Lifeline, Network                       | Constraint-checked donor search, marginal-benefit allocation across the network, rejected donors with reasons, and an approval workflow that reserves stock atomically |
| 4. Intelligent procurement planning  | Source                                  | Orders sized for what redistribution cannot cover, emergency flags when normal lead time is too slow, and a two-person order workflow                                  |
| 5. Explainable decision intelligence | Ask Lastmile, every recommendation card | Every figure traces to records and rules; Ask Lastmile answers questions by calling read-only analytical tools with the user's workspace, roles, and facilities        |

Sandbox tests any of these against simulated crises, and the Medicine Security Score summarizes each facility.

## How it works, end to end

1. **Detect.** Every facility-medicine pair is assessed from its stock, batches, confirmed incoming supply, and consumption history. Pulse shows predicted stockouts, life-saving medicine alerts, and the deadline by which action must start.
2. **Understand.** Foresight shows the demand estimate and the method chosen for it, the expected and pessimistic stockout, which supply was counted and which was not (and why), and the data quality behind the forecast.
3. **Redistribute.** Lifeline searches every other facility for stock it can spare without breaching its own safety stock, checks routes, cold chain, shelf life on arrival, and use before expiry, and builds a network-wide plan. Rejected donors are listed with the reason.
4. **Rescue.** Rescue finds batches projected to expire unused and facilities that can consume them first.
5. **Procure.** Source orders only what redistribution leaves uncovered, shows the order deadline, and flags emergencies.
6. **Decide and act.** People submit, approve, dispatch, receive, and reconcile transfers; procurement officers request and confirm orders. Approval re-checks every constraint against current records and reserves the stock in the same transaction. Nobody approves their own request.
7. **Verify.** The inventory ledger, audit history, and reconciliation check record every change; Sandbox shows what each strategy would have achieved under a crisis; Ask Lastmile explains any figure.

```mermaid
flowchart LR
  subgraph Browser
    UI["Next.js pages<br/>(React Server Components)"]
    FB["Firebase Auth client<br/>(Google, email and password)"]
  end
  subgraph Vercel["Vercel Functions (Node.js)"]
    SA["Server actions and route handlers<br/>(authorization, validation)"]
    DOM["Domain engines (src/domain)<br/>forecast, projection, redistribution,<br/>procurement, score, sandbox"]
    AI["Ask Lastmile<br/>(read-only tools)"]
  end
  DB[("Neon PostgreSQL<br/>ledger, audit, policies")]
  ADM["Firebase Admin SDK<br/>(token and session verification)"]
  GEM["Google Gemini"]
  UI --> SA
  FB -- "ID token" --> SA
  SA --> ADM
  SA --> DOM
  SA --> DB
  DOM --> DB
  AI --> DOM
  AI -. "optional" .-> GEM
```

- **Next.js and TypeScript** (strict) form one application: pages, server actions, route handlers, and the domain engines, which are framework-free TypeScript in `src/domain`.
- **PostgreSQL** (Neon in production) holds every record. **Drizzle** defines the schema and the SQL migrations in `drizzle/`; database constraints and triggers enforce non-negative balances, the append-only ledger and audit log, immutable policy versions, and workspace isolation.
- **Firebase Authentication** proves identity in the browser. The **Firebase Admin SDK** verifies ID tokens on the server and issues HTTP-only session cookies. Access itself (workspaces, roles, facilities) lives in PostgreSQL.
- **Google Gemini** writes Ask Lastmile's answers from tool results when it is configured; otherwise a labelled deterministic summary answers from the same tools.
- **Vercel** hosts the application. Render (Docker) and Google Cloud Run are documented alternatives that were tested locally but are not deployed.

## Modules

| Module           | Purpose                                                                                                                                                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pulse**        | Network command center: predicted stockouts, life-saving medicine alerts, a prioritized intervention queue, security scores, and data freshness.                                                                                                                                          |
| **Briefing**     | One prioritized list of what needs attention (alerts, deadlines, approvals, delays, procurement, expiry, data quality), with changes since the last review.                                                                                                                               |
| **Network**      | Interactive schematic of facilities, routes, closures, proposed transfers, and transfers in progress, filterable by medicine and facility type, with an optional Sandbox overlay.                                                                                                         |
| **Foresight**    | Stockout forecasts per facility and medicine: demand estimate, expected and pessimistic stockout, safety stock, reorder point, supply counted and not counted, method, and data quality.                                                                                                  |
| **Rescue**       | Batches projected to expire unused, and facilities that can use them before expiry.                                                                                                                                                                                                       |
| **Lifeline**     | Constraint-checked redistribution recommendations and the full transfer workflow: submit, approve and reserve, dispatch, receive (including partial receipt and loss), and reconcile.                                                                                                     |
| **Source**       | Procurement recommendations for needs that redistribution does not cover, and a two-person purchase order workflow.                                                                                                                                                                       |
| **Ask Lastmile** | Questions answered by Google Gemini through read-only analytical tools, or by a labelled deterministic summary when Gemini is not configured.                                                                                                                                             |
| **Sandbox**      | Zero Stockout Mission: preset or custom crisis scenarios played through the same engines, comparing no intervention, redistribution, procurement, and both, with an optional comparison of allocation strategies.                                                                         |
| **Admin**        | Guided network setup and data readiness, and permanent maintenance of facilities, the medicine catalogue, suppliers and supplier items, routes, workspace currency, and inventory records (opening balances, deliveries, dispensing, counts, write-offs, batch holds, and batch history). |
| **Data**         | Data-quality indicators, CSV export, and validated CSV import of facilities, medicines, suppliers, supplier items, routes, opening stock, consumption history, and stock counts.                                                                                                          |
| **Members**      | Invitations, reviewed access requests, and facility-scoped roles.                                                                                                                                                                                                                         |

Every page under Facilities shows the **Medicine Security Score** for that facility.

## How the intelligence works

All figures come from deterministic services over the database. Gemini only explains them.

- **Demand.** Each facility-medicine series gets its demand rate from adaptive model selection. Candidates are a 90-day mean, 28-day and 7-day means, and an exponentially weighted mean that switches to the recent 7-day mean when demand is clearly rising (plus Croston's method for intermittent series). Each is scored on past 7-day windows using only earlier history, with under-forecasts weighted 1.25 times over-forecasts; the lowest score wins, and a simpler method within 5% of the best is preferred. When demand is rising the rate never drops below the surge-aware estimate, and with fewer than 8 clean windows the higher of the weighted estimate and the 28-day mean is used. Days when stock ran out are a lower bound on demand, not zero, and days with no record are excluded. Fewer than 7 observed days gives no forecast at all. The chosen method and the reason are shown on each forecast.
- **Stock and supply.** Usable stock is active, unexpired, unreserved stock that is not on hold. Confirmed purchase orders and approved transfers count as incoming supply. Delayed, overdue, requested, and proposed supply does not. Stale inventory reports are rolled forward by expected demand, with no receipts assumed.
- **Projection.** A day-by-day first-expiry-first-out projection over 28 days gives the expected stockout, units lost to expiry, and unmet demand. A pessimistic projection uses a normal approximation of high demand (about the 10th percentile of stockout time). This is not a calibrated probability.
- **Expiry.** One shared definition is used everywhere: units already expired, units projected to expire unused within the 28-day forecast horizon, the same projection over the 120-day rescue look-ahead, what is still at risk after proposed shortage transfers, and what can be rescued by a transfer that passes every check. Each figure is shown with its horizon.
- **Deadlines.** `latest start = pessimistic stockout - (approval + preparation + transit or supplier lead time + buffer)`. Each component is counted once. A deadline is shown as sufficient, action soon, immediate, missed, or unavailable.
- **Redistribution.** LASTMILE builds candidate plans and keeps the one that leaves the least criticality-weighted unmet demand (pessimistic projection, in days of each facility's own demand), then fewer stockout days, then lower transport cost. The main candidate is marginal-benefit allocation: across the whole network, the transfer that removes the most weighted shortage goes first, sized to the recipient's projected shortfall; donors that fewer shortages can reach are used first, token shipments are skipped, and only then is spare surplus used to rebuild safety stock. The other candidate is the original priority heuristic (priority = `criticality x urgency x (1 + access)`), kept as a named baseline. Neither is a proven optimizer, and both are labelled as heuristics. Every proposal passes one constraint checker. The checker covers:
  - same medicine, strength, and form
  - batch status and shelf life on arrival
  - reservations
  - a current donor report
  - an open route with cold chain where needed
  - the donor keeping its safety stock under pessimistic demand
  - the recipient using the stock before expiry

  A transfer that arrives after the stockout is reported as reducing the shortfall, never as preventing it. Approval re-runs the checks against current records.

  For each shortage, an intervention plan shows the risk now, the confirmed supply already counted, each proposed transfer in planning order with the projection after it, the combined outcome if every transfer is approved, the order still needed, the approvals required, and separate redistribution and supplier-order deadlines. Each transfer is sized after the earlier ones from stock they have not claimed, so no unit is counted twice. A plan is described as preventing a stockout only when the combined pessimistic projection shows none, and always as conditional on approval.

- **Rejected donors.** Every donor that was not used is listed with its reason, the evidence, and whether the reason is temporary (stale report, closed route, missing history), depends on current stock and demand, or is structural (no route, no cold chain, a different formulation).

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

  Missing evidence is excluded and reported as assessment coverage. Coverage below 70% makes the score provisional, and below 50% no score is shown. A life-saving medicine needing immediate action raises a separate alert and caps the displayed band; the composite number is never changed, and wherever a capped score appears the uncapped band and the affected medicines are stated next to it.

- **Benchmarks.** The forecast method benchmark compares the LASTMILE estimate with a 90-day historical mean and 28-day and 7-day moving averages (and Croston's method for intermittent series) on the same rolling origins, with no future data and with stockout or missing windows skipped for every method. It reports MAE, WAPE, and bias, pooled and per series. A calibration check reports how often actual demand exceeded the pessimistic 90th-percentile bound, for the normal approximation in use and for a seeded Monte Carlo bootstrap. In Sandbox, allocation strategies (LASTMILE, first come first served, nearest feasible donor, largest eligible surplus) can be compared on redistribution alone under identical checks and demand paths, with unmet demand normalized to days of each pair's demand and weighted by criticality. Results state where another method or strategy does as well or better.

- **Sandbox.** Scenarios (presets for the simulated network, or up to three custom events for any workspace) change an in-memory copy of the records. Each strategy is played forward over seeded demand paths, and identical records, scenario, and seed give identical results. Runs are saved with a fingerprint of their starting data. Sandbox never changes operational records.

All thresholds are configurable operational defaults (policy `sim-policy-v2` when no workspace version has been activated) in `src/domain/policy.ts` and `src/domain/score.ts`. Administrators can activate new versions per workspace under **Admin, Policy**: values are validated (ranges, units, and relationships such as score weights totalling 100), activation needs a reason and an explicit confirmation, versions are immutable and audited, and every forecast, plan, score, transfer, and saved scenario records the version it used. Approval re-checks a pending transfer under the active version, and a saved scenario can be rerun under its original version. These are not clinical or regulatory standards and need validation before real-world use.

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

- Node.js 22 or 24 (developed on Node.js 24) and pnpm 12
- PostgreSQL: Docker (for the included `docker-compose.yml`) or any PostgreSQL 17 database
- For local sign-in and browser tests: the Firebase Auth Emulator, installed with the project as the `firebase-tools` dev dependency. The Firebase CLI documents its own runtime requirements.

## Setup

```bash
pnpm install
cp .env.example .env        # then edit .env
```

Environment variables (see `.env.example`):

| Variable                                                                 | Required     | Purpose                                                                    |
| ------------------------------------------------------------------------ | ------------ | -------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                                                      | For Docker   | Password for the local database container                                  |
| `DATABASE_URL`                                                           | Yes          | Application database                                                       |
| `TEST_DATABASE_URL`                                                      | For tests    | Separate database whose name ends in `_test`; tests refuse any other       |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID`                                        | Yes          | Firebase project id. A `demo-` id means emulator only                      |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`       | Real project | Public web app configuration                                               |
| `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST` | Emulator     | Both set to the emulator address, or both empty                            |
| `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`                          | Real project | Server-only service account credentials                                    |
| `FIREBASE_ADMIN_USE_ADC`                                                 | Optional     | `true` on Google Cloud to use the service identity instead of a key        |
| `LASTMILE_SECURE_COOKIES`                                                | Optional     | `false` only for plain-http local development                              |
| `GEMINI_API_KEY`, `GEMINI_MODEL`                                         | Optional     | Server-only Gemini configuration; no default model                         |
| `GEMINI_ENABLED`                                                         | Optional     | `false` turns Gemini off even when it is configured                        |
| `GUEST_ACCESS_ENABLED`, `GUEST_SESSION_SECRET`                           | Optional     | Turn on guest exploration; the secret (32+ characters) signs guest cookies |
| `GUEST_CLIENT_IP_HEADER`                                                 | Optional     | Trusted single-address client header for per-address guest limits          |
| `SANDBOX_MAX_PATHS`, `SANDBOX_MAX_HORIZON_DAYS`                          | Optional     | Lower the scenario size limits (200 paths, 56 days) on small servers       |
| `GUEST_SANDBOX_ENABLED`                                                  | Optional     | `false` stops guests running scenarios (members still can)                 |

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

   This works only while the workspace has no network administrator.

**Access lifecycle.** People sign in with Google or with an email and password (account creation, verification email with a 60-second resend cooldown, and password reset all use Firebase; LASTMILE stores no passwords). An unverified email never gets a session. A verified account with no membership sees an access page: it can accept an invitation link, request access (name, organization, optional facility, intended use, and reason; the email comes from the verified sign-in), follow or withdraw a pending request, explore the guest network, or sign out. Under **Members**, a network administrator approves a request by choosing the role and facility, or declines it; approval never grants network administration, nobody decides their own request, and the membership, decision, and audit record are written in one transaction. Invitations remain a direct alternative.

## Guest exploration

With `GUEST_ACCESS_ENABLED=true` and a `GUEST_SESSION_SECRET` of at least 32 random characters, the sign-in page offers **Explore LASTMILE** to visitors without an account.

- A guest session is a signed, HTTP-only cookie with a random id that expires after two hours. There is no account, membership, or database row for a guest.
- Guests see the synthetic Aaranya network built in memory from the same seed and reference date as the exploration workspace's initial records. They never write to the database. Pages that list transfers and orders run read-only queries for the `guest` workspace, which the database's workspace constraints keep permanently empty, so guests cannot see operational or exploration records and no guest can affect another. Guest pages therefore still need the database to be reachable.
- Guests can use Pulse, Briefing, Network, Foresight, Rescue, Lifeline and Source recommendations, facility scores, and Ask Lastmile with the built-in summary only (never Gemini).
- Guest Sandbox runs are unsaved previews limited to 20 demand paths and 28 days, 5 runs per guest per 10 minutes and 6 per minute across all guests. A run occupies the server process while it computes, so guest runs are also limited by their measured duration: once they have used 20% of the last 10 minutes, new guest runs are refused until time frees up. This adapts to the host: about 3 seconds per run on one vCPU, but 15 to 60 seconds on a 0.1 CPU instance, where only a few guest runs fit in 10 minutes.
- New guest sessions are limited to 120 per server instance per hour. A per-address limit (10 per hour) applies only when `GUEST_CLIENT_IP_HEADER` names a header your platform sets and overwrites with the caller's single address. Forwarded headers such as `X-Forwarded-For` can contain client-supplied values, so they are not trusted by default.
- Admin, Data, Members, exports, saved runs, and every server action require a member session; guests are refused.

These limits are held in memory per server instance, so they reset on restart and each instance counts separately. A public deployment should add edge protection, such as rate limiting at a CDN or load balancer in front of the service.

**Exploration options.** There are two persistent workspaces, operational and exploration, plus the in-memory guest network:

| Who                                         | Data                                   | Can change records                  | Gemini |
| ------------------------------------------- | -------------------------------------- | ----------------------------------- | ------ |
| Guest (no account)                          | In-memory simulated network            | No; Sandbox previews only, unsaved  | No     |
| Invited member of the exploration workspace | Seeded simulated network in PostgreSQL | Yes, by role; shared by all members | Yes    |
| Invited member of the operational workspace | Real records                           | Yes, by role                        | Yes    |

Members of the exploration workspace share one simulated network; there are no private per-person training copies. To start the exploration workspace over, restore it from a backup or rebuild a separate database with `pnpm db:seed`.

## Setting up an operational network

The operational workspace starts empty, and nothing simulated is ever loaded into it. A network administrator sets it up entirely in the application; **Admin** shows a checklist whose progress is counted from the records themselves:

1. **Facilities**: register each facility with a code, name, type, time zone, and optional schematic map position.
2. **Medicine catalogue**: one entry per substance, strength, and form, with the base unit every quantity is counted in, a criticality tier, and a storage requirement (ambient or cold chain).
3. **Suppliers and supplier items**: which supplier provides which medicine, with lead time and, if known, price.
4. **Routes**: travel time, cost if known, cold-chain capability, and availability between facilities.
5. **Opening inventory**: each batch held at go-live, with batch number, expiry date, quantity, value if known, and status. Opening balances are the first entries in the inventory ledger; a batch already on record is never overwritten.
6. **Consumption history**: past daily dispensed quantities (no patient information). At least 7 observed days per medicine are needed to forecast, and 14 or more for adequate evidence.

Each step can be done with forms or with CSV files on the **Data** page. Header-only templates and a column reference are generated from the import contracts. Every file is previewed first, with row-level errors for unknown references, invalid values, duplicates within the file, and conflicts with existing records. A file with any error is not applied, a file is applied in one transaction, and the same file cannot be applied twice. Rows identical to existing records are skipped; rows that differ are reported as conflicts and never overwrite master data.

After go-live:

- **Inventory** under Admin records deliveries that did not come through a LASTMILE order or transfer, daily dispensing (stock is reduced earliest expiry first and the day is added to demand history), physical counts, write-offs, and batch holds (quarantined, recalled, damaged). Each batch has a ledger and audit history.
- Imported consumption history never changes stock; dispensing recorded in LASTMILE does. A day with imported history cannot also receive dispensing, so the two are never mixed.
- Master data is deactivated rather than deleted. A facility or medicine that still holds stock or has open transfers or orders cannot be deactivated, and a medicine's substance, strength, form, and unit are locked once stock or history uses it.
- The workspace currency (an ISO 4217 code) labels every cost. Unknown costs are shown as unavailable, never as zero.
- Data readiness lists facilities without stock or routes, medicines without suppliers or history, stale reports, pairs with too little history (shown as not assessed, not as low risk), and missing costs, with a link to resolve each.

Medicines, suppliers, facilities, and everything linked to them belong to one workspace. The database refuses any record that links master data from different workspaces.

## Gemini

Ask Lastmile works without Gemini, using a deterministic summary that is labelled as such. To enable Gemini, set `GEMINI_API_KEY` and `GEMINI_MODEL` in `.env`, then check them:

```bash
pnpm ai:check          # confirms the model exists and supports content generation
pnpm ai:check --ping   # also sends one minimal generation request
```

The key stays on the server.

- **Context:** each request carries the signed-in user's workspace, whether its data is simulated, the evaluation date, and the user's roles and facilities, taken from the server session. Questions about "my facility" resolve to the user's own scope, and follow-up questions reuse the facility and medicine asked about earlier (up to six turns).
- **Tools:** the model can call only read-only tools that return figures computed by LASTMILE: policy, network overview, facilities, medicines, stockout forecasts, redistribution options with rejected donors, procurement recommendations, shortages, expiry exposure, and transfer details.
- **Grounding:** every figure must come from a tool result; answers that state figures without consulting a tool are replaced by the deterministic summary.
- **Limits:** questions are limited per user per minute, tool rounds and the whole request time are bounded, and rate-limit errors are retried once.
- **Fallback:** if Gemini is disabled, fails, or states figures without consulting the tools, the deterministic summary answers from the same tools and says why. Every answer is labelled with which of the two produced it.
- **No changes:** the assistant cannot approve, reserve, order, or change anything.

## Testing

```bash
pnpm lint
pnpm typecheck
pnpm test                # unit tests (domain logic, seed, assistant, sandbox)
pnpm test:integration    # real PostgreSQL: inventory invariants, concurrency, transfers, orders, access, imports, onboarding
pnpm test:e2e            # builds the app, starts the Auth Emulator, seeds the test database, runs Playwright
```

Integration and browser tests rebuild the database named in `TEST_DATABASE_URL`, which must end in `_test`, and never touch `DATABASE_URL`. Browser tests always use the Auth Emulator with a `demo-` project, never call Gemini, and build into `.next-e2e`, whatever your `.env` contains, so a real Firebase or Gemini configuration is never used by tests.

## Production build

```bash
pnpm build
pnpm start
```

A `Dockerfile` is included. `NEXT_PUBLIC_*` values are compiled into the browser bundle, so pass them as build arguments. Server secrets are runtime environment variables only. Back up the target database, then run `pnpm db:migrate` against it before starting a new version. Migrations are applied in order from `drizzle/` and are never run automatically by the application.

## Deployment

The live application runs on **Vercel** (Hobby plan, Fluid compute) with PostgreSQL on **Neon** and the project's **Firebase** Authentication. The whole Next.js application deploys as one project; there is no separate backend. Render (Docker) and Google Cloud Run are documented below as alternatives that were tested locally; neither is deployed.

### 1. Neon database

1. Create a Neon project and keep two connection strings for the same branch and database: the **direct** one, and the **pooled** one (its host contains `-pooler`).
2. Initialise the empty database with the committed migrations only, from your workstation, with `DATABASE_URL` set to the direct string for that one command (it is not stored anywhere):

   ```bash
   DATABASE_URL='<direct connection string>' pnpm db:migrate
   ```

   Do not restore local backups or copy local users into it. The operational workspace starts empty and is set up in the application. Guests use the in-memory simulated network and need no seed.

3. Use the **pooled** string for the application. Change `sslmode=require` to `sslmode=verify-full`: the `pg` driver already treats `require` as full verification and warns that this will change. The application uses only transaction-scoped advisory locks and `SET LOCAL`, which Neon's transaction-mode pooler supports. Each function instance opens at most 10 connections and closes idle ones after 10 seconds; the pooler accepts up to 10,000 client connections and queues work beyond the compute's active limit.

Before every later migration, create a Neon branch (or a dump) as a restore point, run `pnpm db:migrate` with the direct string, then deploy the version that needs it. The application never migrates on its own.

### 2. Vercel project

Import the GitHub repository (on Hobby it must belong to a personal account, not an organization). Framework preset **Next.js**, root directory the repository root, default build and install commands, no `vercel.json`. Under Settings, Functions: Fluid compute on (the default for new projects), Function Region **Singapore (`sin1`)** next to Neon's `ap-southeast-1`, and Max Duration **60 seconds**. Node.js 24.x is selected by `engines` in `package.json`.

### 3. Environment variables (Production)

| Variable                                  | Value                                                                           | Secret |
| ----------------------------------------- | ------------------------------------------------------------------------------- | ------ |
| `ENABLE_EXPERIMENTAL_COREPACK`            | `1`, so the build uses the pinned pnpm 12 from `packageManager`                 | No     |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID`         | Firebase project id (compiled in at build time)                                 | No     |
| `NEXT_PUBLIC_FIREBASE_API_KEY`            | Firebase web API key (public; compiled in at build time)                        | No     |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`        | `<project-id>.firebaseapp.com`                                                  | No     |
| `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST` | leave unset                                                                     | No     |
| `DATABASE_URL`                            | Neon **pooled** string with `sslmode=verify-full`                               | Yes    |
| `FIREBASE_CLIENT_EMAIL`                   | service account client email                                                    | Yes    |
| `FIREBASE_PRIVATE_KEY`                    | service account private key (multi-line or with `\n` escapes)                   | Yes    |
| `FIREBASE_ADMIN_USE_ADC`                  | `false`                                                                         | No     |
| `GUEST_ACCESS_ENABLED`                    | `true` to offer guest exploration                                               | No     |
| `GUEST_SESSION_SECRET`                    | at least 32 random characters                                                   | Yes    |
| `GUEST_CLIENT_IP_HEADER`                  | `x-real-ip` (Vercel overwrites the forwarded headers with the caller's address) | No     |
| `GUEST_SANDBOX_ENABLED`                   | `false` (see the limits below)                                                  | No     |
| `SANDBOX_MAX_PATHS`                       | `50`                                                                            | No     |
| `SANDBOX_MAX_HORIZON_DAYS`                | `28`                                                                            | No     |
| `GEMINI_ENABLED`                          | `false` until Gemini generation has been verified live                          | No     |

Do not set `FIREBASE_AUTH_EMULATOR_HOST` or `LASTMILE_SECURE_COOKIES` (cookies are Secure by default). `GEMINI_API_KEY` and `GEMINI_MODEL` are added only when Gemini is enabled. Only the `NEXT_PUBLIC_FIREBASE_*` values reach the browser bundle, and the build does not connect to the database. Keep production secrets scoped to the Production environment, not Preview.

Generate the guest secret without displaying it, for example by copying it straight to the clipboard:

```bash
node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64url'))" | clip      # Windows
node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64url'))" | pbcopy    # macOS
```

### 4. Firebase

Enable the Google and Email/Password sign-in providers. Add the `vercel.app` production domain (and any custom domain) under Authentication, Settings, **Authorized domains**. Sign-in uses popups through the project's `firebaseapp.com` auth domain. Preview deployments get other domains, so sign-in works there only if you add those too.

### 5. First administrator

Sign in to the deployed application with the administrator's verified email (it shows the access page). Then, from your workstation with the real Firebase Admin credentials in your local `.env`, run the bootstrap once per workspace with `DATABASE_URL` set to the Neon direct string for that command only:

```bash
DATABASE_URL='<direct connection string>' pnpm admin:bootstrap --email you@example.org --workspace operational
DATABASE_URL='<direct connection string>' pnpm admin:bootstrap --email you@example.org --workspace exploration
```

Each refuses once its workspace has a network administrator. Everyone else joins by invitation or by an approved access request under **Members**.

### 6. Verification after deploy

- `/api/health` returns `{"status":"ok"}`.
- Signed out, `/` redirects to `/sign-in`; `/api/export/inventory.csv` returns 401.
- **Explore LASTMILE** starts a guest session; Admin redirects to sign-in and exports return 403 for a guest.
- The administrator can sign in, sees the operational workspace's setup checklist under **Admin**, and Ask Lastmile labels its answers as the deterministic summary while Gemini is disabled.
- Response headers show the session cookies as `Secure; HttpOnly`.

### Vercel limits that matter

- Each function has 1 vCPU and 2 GB, the size LASTMILE was measured on locally: the first page on a new instance takes about 6 seconds, warm pages 0.1 to 0.6 seconds, and a scenario run about 3 seconds of CPU.
- Hobby includes 4 hours of Active CPU per month, and exceeding a Hobby allotment pauses the feature until 30 days have passed. Scenario runs and the first page on a new instance are the expensive requests.
- Each function instance has its own memory, so the network caches and every LASTMILE rate limit and time budget apply per instance, not across the deployment. They cannot bound total guest usage, so guest scenario runs are turned off with `GUEST_SANDBOX_ENABLED=false`; guests keep every other page, and members can still run bounded scenarios.
- Hobby allows one WAF rate-limiting rule (per client IP, fixed window of 10 seconds to 10 minutes, counted per region). Use it on dynamic requests, for example: request path does not start with `/_next/`, 120 requests per 60 seconds per IP, action 429. It limits single clients, not distributed traffic.
- Runtime logs are kept for 1 hour. Hobby is intended for personal, non-commercial use.

### Alternatives (tested locally, not deployed)

**Render (Docker).** The included `Dockerfile` builds the same application. Create a Web Service with Language Docker, branch `main`, the root `Dockerfile`, an empty Docker command, and an empty health check path on the Free plan (its TCP check). Use the variables above, except `ENABLE_EXPERIMENTAL_COREPACK` (the image uses Corepack itself), and set `SANDBOX_MAX_PATHS=30`. Render passes every variable to the build as a build argument; the Dockerfile declares only the four `NEXT_PUBLIC_FIREBASE_*` arguments, so secrets never reach the image. Do not set `PORT` or `NODE_OPTIONS`: the image listens on Render's `PORT` and sets a connection timeout that CPU-limited instances need.

Measured with the image limited to 0.1 CPU and 512 MB (Render Free): the server is ready 25 to 35 seconds after starting, plus Render's spin-up of about a minute after 15 idle minutes; the first page takes 35 to 55 seconds and later pages 0.5 to 6.5 seconds; a guest scenario takes 15 to 60 seconds and blocks the instance while it runs; memory stayed below 100 MB. That suits a preview, not operational use.

**Google Cloud Run.** The same image runs on Cloud Run with the same variables. There, `FIREBASE_ADMIN_USE_ADC=true` can replace `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`: the Admin SDK uses the service account, which needs the Firebase Authentication Admin role (`roles/firebaseauth.admin`) in the Firebase project.

## Dataset and provenance

Everything in the exploration workspace and the guest network is **synthetic**. No record describes a real facility, patient, supplier, or observation, and the interface labels it as synthetic wherever it appears.

LASTMILE ships two generated networks, both built by the same seeded generator (`src/seed/generate.ts`):

| Network                                | Used for                                                                   | Definition              |
| -------------------------------------- | -------------------------------------------------------------------------- | ----------------------- |
| **Aaranya District Health Network**    | The live exploration workspace and the public guest network                | `src/seed/aaranya.ts`   |
| Northfield (the original test network) | Local development, automated tests, and the independent benchmark fixtures | `src/seed/catalogue.ts` |

**Aaranya (dataset version `aaranya-2026.1`, seed `20261208`, reference date 8 December 2026).**

- **Reference-informed, from official sources:**
  - 35 essential medicines whose names, dosage forms, and strengths are taken from India's [National List of Essential Medicines 2022](https://cdsco.gov.in/opencms/opencms/en/consumer/Essential-Medicines/) (each entry notes its NLEM section), across maternal health, emergency care, diabetes, cardiovascular, respiratory, anti-infective, diarrhoea, and general use.
  - 12 facilities on the levels of the [Indian Public Health Standards 2022](https://nhm.gov.in/index1.php?lang=1&level=3&lid=154&sublinkid=284): a district drug warehouse, a district hospital, 2 sub-district hospitals, 3 community health centres, and 5 primary health centres, with warehouse-to-facility distribution as in state systems such as [C-DAC e-Aushadhi](https://cdac.gov.in/index.aspx?id=achieve_health_informatics).
  - Which levels stock each medicine follows the [NHSRC facility-wise Essential Medicines Lists](https://qps.nhsrcindia.org/free-drugs-service-initiatives/essential-medicines-list), simplified where noted (for example, artemether-lumefantrine only from sub-district hospitals up, omeprazole not at primary health centres): 331 facility-medicine pairs.
  - The emphasis on stock on hand, expiry, and wastage visibility follows WHO's [last-mile logistics information system guidance](https://www.who.int/publications/i/item/9789240111585) and [procurement guidance](https://www.who.int/teams/health-product-policy-and-standards/medicines-selection-ip-and-affordability/medicines-policy/medicines-supply/procurement-of-medicines). These sources give lists and structures; none provides consumption or inventory figures, and none is claimed to.
- **Generated (synthetic):** 180 days of daily dispensing (about 59,000 records), 2,219 batches with expiry dates (778 still holding stock), 56,251 ledger movements, 113 open purchase orders, 6 fictional suppliers with lead times of about 5 to 16 days, 70 routes, and every price in INR (synthetic assumptions for scale, not procurement prices). Demand is stable, weekly, seasonal (monsoon diarrhoea for ORS, zinc, and malaria treatment), intermittent (for example albendazole and calcium gluconate), or surging, and days when stock ran out are recorded as censored. A reporting gap, a stale facility report, an expired batch, and a quarantined batch are included.
- **Designed situations, discovered by the engines** (none is hard-coded in the interface): surging oxytocin demand at Riverbend and Lakeside competing for the same donors; a district hospital with genuine surplus and sub-district hospitals whose surplus is protected by their own safety stock; a district-wide magnesium sulphate squeeze that transfers cannot cover, leaving emergency procurement; amoxicillin capsules short at Kesarpur while the surplus is the non-interchangeable oral liquid; a remote primary health centre (Kolipara) with a monsoon ORS surge and washed-out roads; insulin short at Lakeside with a slow cold-chain route; atorvastatin and metformin batches that will expire unless moved; and delayed supplier orders.
- **Reference date.** The dataset describes 8 December 2026. The exploration workspace stores that time (`workspace_setting.reference_at`) and is always evaluated as of it, and the banner says so, so its shortages and expiry dates do not silently drift as the calendar moves; the history is never rewritten. The operational workspace always uses the live clock, and the database refuses a reference time for it.
- **Guest network.** Guests see the same Aaranya records, generated in memory with the same seed and reference time. They match the exploration workspace's initial records; members' later actions in exploration (transfers, receipts) change only the workspace.
- **Provenance in production.** The exploration workspace's `workspace_setting.dataset` holds the dataset name, version, seed, reference date, generation method, sources, assumptions, and counts.
- **Reproduce.** `pnpm db:seed --dataset aaranya` seeds an empty exploration workspace only, in one locked transaction, refuses to run twice, and fails if any batch balance does not reconcile with its ledger. `pnpm db:seed` (default `--dataset northfield`) loads the test network locally.
- **Evaluation data is separate.** The forecast and allocation benchmarks use the Northfield generator on independent seeds (777 and 4242) that no presentation scenario was tuned on; the Aaranya definition did not change Northfield's output (verified byte for byte), and benchmark results are reported as measured, including where simpler methods do better.

## Guided tour and precomputed scenarios

- **Guided tour** (`/tour`, linked from Pulse, the guest banner, and the navigation): an optional walk through one real shortage, chosen from the engine output as the highest-priority life-saving shortage that has both a feasible transfer and a rejected donor. Each step (Pulse, Foresight, Lifeline, Rescue, Source, Sandbox, Ask Lastmile) links to the real page with the finding stated from computed figures; a step bar gives progress, Previous, Next, and Exit.
- **Precomputed scenarios.** Guests cannot run Sandbox scenarios on the serverless deployment, so the five preset crises were run in advance through the real Sandbox engine on the exact guest records (`pnpm showcase:scenarios`, stored in `src/data/showcase-scenarios.json`, 42 KB). Each is stored with the dataset version, seed, scenario inputs, policy version, an engine revision hash, and the input fingerprint; the page labels it "Precomputed simulation, not a live run" and warns if the fingerprint no longer matches the guest records. A unit test checks the fingerprint and that a rerun reproduces the stored outcome exactly. Signed-in exploration members run scenarios live within the deployment's limits.

## Assumptions and limitations

- **Synthetic data.** The exploration and guest data is synthetic (see Dataset and provenance), described as of its 8 December 2026 reference date. LASTMILE does not connect to external inventory systems; operational data enters through the forms and imports described above.
- **Two workspaces.** Operational (real records) and exploration (simulated) are fully separate, enforced by database constraints. There are no per-person training copies. Guests see an in-memory simulated network and never reach either workspace's records.
- **Policy defaults.** Criticality tiers, safety-stock settings (service-level z-values and minimum cover days per tier), the 28-day forecast horizon, the 90-day history window, the 72-hour staleness limit, expiry buffers, and score weights are configurable operational defaults, not clinical or regulatory standards. They need operational and pharmaceutical validation.
- **Forecasts.** Methods are chosen per series among simple, transparent candidates. Each forecast page shows a rolling-origin backtest, and the method benchmark compares methods on your data. On the stable simulated network a fixed 90-day mean has lower pooled WAPE than the adaptive selection (held-out networks: 2.50%, 2.46% and 2.30% against 2.65%, 2.61% and 2.43%). The adaptive selection is used because it responds when demand changes and penalizes under-forecasts, which cause stockouts, more than over-forecasts. Day-of-week effects are not modelled, and no future accuracy is claimed. Fewer than 7 observed days gives no forecast at all.
- **Uncertainty.** The pessimistic estimate is a normal approximation. The calibration check compares it with a Monte Carlo bootstrap on past data; neither is a calibrated probability.
- **Supply assumptions.** Confirmed orders and approved transfers count as incoming supply; delayed, overdue, requested, and proposed supply does not. Supplier lead times, travel times, transport costs, and route availability are estimates from the records, not live tracking. A transfer is feasible only if it arrives within the horizon, respects cold chain, leaves the donor its safety stock, and can be used before expiry.
- **Redistribution.** Heuristics, not a proven-optimal solver. The Sandbox allocation comparison shows each strategy's measured outcome, including where a simpler strategy does as well or better. The plan in use typically makes more, smaller transfers, and its transport cost is roughly twice the priority heuristic's; on the simulated network about a third of that cost is safety-stock top-ups made after every shortage is served. Under a network-wide demand surge, allocating from the largest surplus did slightly better in simulation, but adding it as a candidate never changed which plan was chosen, so it was not added.
- **Human approval.** LASTMILE recommends; people decide. Every transfer and order needs an authorized person, and the submitter of a transfer or requester of an order cannot approve or confirm it.
- **Costs** are simulated assumptions in the exploration data; in the operational workspace unknown costs are shown as unavailable, never as zero.
- **Ask Lastmile and Gemini.** Live Gemini generation has not succeeded yet: the configured model (`gemini-3.8-flash`) is listed as supporting generation, but the latest single verification request returned `UNAVAILABLE`. Production therefore runs with `GEMINI_ENABLED=false`, and Ask Lastmile answers with its deterministic summary, labelled as such, from the same read-only tools. Guests never reach Gemini.
- **Guest scenarios.** On the Vercel Hobby deployment guests cannot run Sandbox scenarios (`GUEST_SANDBOX_ENABLED=false`), because in-memory limits cannot bound usage across serverless instances. Signed-in members can run scenarios within `SANDBOX_MAX_PATHS` and `SANDBOX_MAX_HORIZON_DAYS`.
- **Dependency advisory.** `pnpm audit --prod` reports one high and one low advisory in `@grpc/grpc-js` 1.9.16, pulled in by the Firebase JavaScript SDK's Firestore module (`firebase` 13.4.0, the latest release, pins `~1.9.0`, and 1.9.16 is the newest 1.9 release). LASTMILE never imports Firestore, and the module is in neither the browser bundle nor any server trace, so the affected code is not reachable. Overriding the version would break Firestore's declared range, so it is documented rather than forced.
- **Rate limits** on guest sessions, guest scenarios, and assistant questions are held in memory per server instance. Access requests are limited in the database (3 per person per day). A public deployment should add edge rate limiting.
- **Free-tier hosting.** Vercel Hobby's monthly CPU allotment and per-instance memory, and Neon's free compute, bound what the live demonstration can serve.
- **No background jobs.** Briefings and analytics are computed on request; there is no scheduled monitoring. Score history is not stored.
- **Policy scope.** Policy changes apply to the workspace as a whole; there is no per-facility policy.
- **Not clinical software.** Supply-chain decision support only. LASTMILE gives no clinical advice, collects no patient information, and has not been clinically validated. No regulatory, privacy, or pharmaceutical-distribution compliance is claimed; deployment in a regulated setting needs its own security, operational, and quality validation.
