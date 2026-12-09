<p align="center">
  <img src="docs/assets/readme-banner.png" alt="LASTMILE: Medicine without gaps. Predictive Medicine Security Network." width="100%">
</p>

<p align="center">
  <strong>Predictive medicine supply intelligence for preventing stockouts, reducing expiry waste, and coordinating healthcare distribution.</strong>
</p>

<p align="center">
  <a href="https://lastmile-health.vercel.app"><img alt="Live application" src="https://img.shields.io/badge/live-lastmile--health.vercel.app-64E6B4?labelColor=092D2B"></a>
  <a href="https://github.com/sranswal/lastmile/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/sranswal/lastmile/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-092D2B?logo=nextdotjs">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white">
  <img alt="PostgreSQL on Neon" src="https://img.shields.io/badge/PostgreSQL-Neon-4169E1?logo=postgresql&logoColor=white">
  <img alt="Firebase Authentication" src="https://img.shields.io/badge/Firebase-Authentication-FFCA28?logo=firebase&logoColor=black">
  <img alt="Deployed on Vercel" src="https://img.shields.io/badge/deployed%20on-Vercel-000000?logo=vercel">
</p>

<p align="center">
  <a href="https://lastmile-health.vercel.app"><strong>Live demo</strong></a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="docs/methodology.md">Methodology</a> ·
  <a href="docs/dataset.md">Dataset</a> ·
  <a href="docs/security.md">Security</a> ·
  <a href="docs/deployment.md">Deployment</a>
</p>

---

## Chosen vertical and challenge

**Vertical:** Healthcare Supply-Chain Intelligence (our descriptive label).
**Challenge:** The Last-Mile Healthcare Crisis: Preventing Essential Medicine Stockouts Before They Happen.

Facilities run out of essential medicines while the same medicines sit unused, or expire, at facilities nearby. Stock visibility is fragmented, ordering is reactive, approvals are slow, and nobody has a shared view of what will run out next. The smallest, most remote facilities are hit first.

## The solution

LASTMILE gives a district health network one view of what will run out, where, and when, and a plan to prevent it:

- it **forecasts** each facility's stock of every medicine from its own consumption history;
- it **finds safe surplus** elsewhere in the network and plans transfers that arrive before the stockout;
- it **rescues** stock that would otherwise expire, and **plans the procurement** that transfers cannot cover;
- it runs every transfer and order through an **approved human workflow**, and **explains** each recommendation from the records behind it.

**Primary user:** the district supply-chain administrator who decides each day where to intervene first. Facility staff work in the same system with facility-scoped roles (inventory operator, transfer approver, procurement officer, analyst).

**Try it:** open the [live demo](https://lastmile-health.vercel.app) and choose **Explore the demo**. It is a read-only session on a synthetic district network with a guided tour; no account is needed.

## Capabilities

| Module                      | What it does                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Pulse**                   | Network command centre: the most urgent shortages, life-saving medicine alerts, and the action queue  |
| **Foresight**               | Per-facility forecasts with expected and pessimistic stockout dates and intervention deadlines        |
| **Lifeline**                | Network-wide redistribution plans, with constraint checks, rejected donors, and the transfer workflow |
| **Rescue**                  | Batches projected to expire unused, matched to facilities that can use them in time                   |
| **Source**                  | Orders sized for what transfers cannot cover, emergency flags, and a two-person order workflow        |
| **Network**                 | Map of facilities, routes, closures, proposed transfers, and transfers in progress                    |
| **Medicine Security Score** | One explainable score per facility across six weighted dimensions                                     |
| **Sandbox**                 | Crisis scenarios (outbreaks, road closures, supplier delays) played through the same engines          |
| **Ask Lastmile**            | Answers questions from LASTMILE's own figures through read-only tools, with links to the evidence     |

## Screenshots

All screenshots show the synthetic Aaranya demonstration network.

<table>
  <tr>
    <td width="50%"><img src="public/screenshots/landing.png" alt="Public landing page with the hero, the value proposition, and the Explore the demo call to action"><br><sub><b>Landing page</b></sub></td>
    <td width="50%"><img src="public/screenshots/pulse.png" alt="Pulse command centre with the three most urgent shortages, life-saving alerts, and metric cards"><br><sub><b>Pulse</b>: what needs attention first</sub></td>
  </tr>
  <tr>
    <td><img src="public/screenshots/foresight.png" alt="Foresight detail with the projected inventory chart, stockout figures, and the intervention timing"><br><sub><b>Foresight</b>: one medicine at one facility</sub></td>
    <td><img src="public/screenshots/lifeline.png" alt="Lifeline plan for one shortage with a stockout timeline and two transfer steps"><br><sub><b>Lifeline</b>: a coordinated transfer plan</sub></td>
  </tr>
  <tr>
    <td><img src="public/screenshots/network.png" alt="Network map of facilities coloured by risk, with routes and proposed transfers"><br><sub><b>Network</b>: risk and routes</sub></td>
    <td><img src="public/screenshots/sandbox.png" alt="Precomputed Sandbox scenario comparing strategies under an obstetric demand surge"><br><sub><b>Sandbox</b>: a precomputed crisis scenario</sub></td>
  </tr>
</table>

## How it works

```mermaid
flowchart LR
  D["Detect<br/><sub>every facility and medicine</sub>"] --> F["Forecast<br/><sub>expected and pessimistic stockout</sub>"]
  F --> R["Redistribute<br/><sub>safe surplus, checked routes</sub>"]
  R --> X["Rescue<br/><sub>expiring batches</sub>"]
  X --> P["Procure<br/><sub>only what transfers cannot cover</sub>"]
  P --> A["Approve<br/><sub>people decide, stock reserved atomically</sub>"]
  A --> V["Verify<br/><sub>ledger, audit, reconciliation</sub>"]
```

1. **Detect.** Each facility-medicine pair is assessed from stock, batches, confirmed incoming supply, and consumption history.
2. **Forecast.** Demand is estimated per series by adaptive method selection on past windows. A day-by-day first-expiry-first-out projection gives the expected and pessimistic stockout, and each intervention gets a latest start date.
3. **Redistribute.** Lifeline searches every other facility for stock it can spare without breaching its own safety stock. It checks formulation, shelf life on arrival, route and cold chain, and use before expiry. It keeps the candidate plan that leaves the least criticality-weighted unmet demand.
4. **Rescue and procure.** Expiring batches are matched to facilities that will use them. Orders cover only what remains, and an order is flagged as an emergency when normal lead time is too slow.
5. **Approve and verify.** People submit, approve, dispatch, receive, and reconcile. Approval re-checks every constraint and reserves stock in one transaction, and nobody approves their own request.

6. **Explain.** Ask Lastmile answers from the same figures through read-only tools (forecast, redistribution options with rejected donors, procurement, shortages, expiry and rescue). Its context comes from the server session, never from the conversation: the workspace, whether the data is synthetic, the reference date, and the user's roles and facility. "My facility" resolves to the user's own facility, and follow-ups ("why was another donor rejected?", "what if this transfer is delayed?") refer to the shortage discussed. It refuses to act ("approve the transfer"), stays inside the user's workspace, and asks which facility is meant when a question is ambiguous. With Gemini enabled, the model writes the answer from tool results and figures stated without a tool call are rejected. Without Gemini, a labelled deterministic summary answers from the same tools.

Every figure comes from deterministic services; the assistant only explains them. The challenge's illustrative example (Medicine X short at Facility A, surplus at Facility B partly expiring) is reproduced with stated assumptions in [`tests/unit/official-example.test.ts`](tests/unit/official-example.test.ts). The details, including the benchmarks, are in [docs/methodology.md](docs/methodology.md).

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Next.js pages<br/>(React Server Components)"]
    FB["Firebase Auth client"]
  end
  subgraph Vercel["Vercel Functions (Node.js)"]
    SA["Server actions and route handlers<br/>(authorization, validation)"]
    DOM["Domain engines<br/>forecast, projection, redistribution,<br/>procurement, score, sandbox"]
    AI["Ask Lastmile<br/>(read-only tools)"]
  end
  DB[("Neon PostgreSQL<br/>ledger, audit, policies")]
  ADM["Firebase Admin SDK"]
  UI --> SA
  FB -- "ID token" --> SA
  SA --> ADM
  SA --> DOM
  SA --> DB
  DOM --> DB
  AI --> DOM
```

One Next.js application in strict TypeScript, organised as a modular monolith. Firebase Authentication proves identity; workspaces, roles, and facility scopes live in PostgreSQL and are checked on the server for every request. Database constraints and triggers enforce non-negative balances, the append-only ledger and audit log, and workspace isolation.

```
src/domain/       Framework-free logic: demand, projection, deadlines, redistribution, procurement, score
src/server/       Database access, inventory and transfer services, auth, analytics loaders, assistant
src/app/          Pages, server actions, and route handlers
src/components/   Interface components
src/seed/         Deterministic synthetic networks (Aaranya, Northfield)
drizzle/          SQL migrations
tests/            unit, integration (real PostgreSQL), e2e (Playwright with the Auth Emulator)
docs/             Architecture, methodology, dataset, security, deployment
```

More in [docs/architecture.md](docs/architecture.md) and [docs/security.md](docs/security.md).

## Getting started

Requirements: Node.js 22 or 24, pnpm 12, and PostgreSQL 17 (Docker or your own).

```bash
pnpm install
cp .env.example .env     # emulator defaults; set POSTGRES_PASSWORD and the URLs to match
pnpm db:up               # PostgreSQL in Docker
pnpm db:migrate
pnpm db:seed             # synthetic network in the exploration workspace
pnpm auth:emulator       # terminal 1: Firebase Auth Emulator
pnpm auth:demo-users     # emulator-only demo accounts (password: lastmile-demo)
pnpm dev                 # terminal 2: http://localhost:3000
```

Sign in as `admin@lastmile.demo`. To offer the read-only demo locally, set `GUEST_ACCESS_ENABLED=true` and a `GUEST_SESSION_SECRET` of at least 32 characters. Real Firebase, Neon, Vercel, and Gemini configuration are covered in [docs/deployment.md](docs/deployment.md).

## Testing

```bash
pnpm format:check && pnpm lint && pnpm typecheck
pnpm test                # unit: forecasting, projection, allocation, scores, assistant, sandbox
pnpm test:integration    # real PostgreSQL: inventory invariants, concurrency, transfers, orders, access
pnpm test:e2e            # Playwright with the Auth Emulator, including axe accessibility checks
```

Integration and browser tests use a separate database whose name must end in `_test`, never call Gemini, and never use a real Firebase project. CI runs formatting, lint, typecheck, unit coverage, integration tests, the production build, and Chromium browser tests (including WCAG 2.2 AA axe checks) on every push to `main` and every pull request. `pnpm test:coverage` reports all source files, including files not exercised by unit tests; database and browser coverage are verified separately.

## Assumptions and limitations

- **Synthetic data.** The demo and exploration workspace use the synthetic Aaranya network, described as of its reference date of 8 December 2026. Its structure follows India's NLEM 2022 and IPHS 2022, and every stock, demand, and price figure is generated ([dataset.md](docs/dataset.md)). LASTMILE does not connect to external inventory systems; real data enters through forms and validated CSV imports.
- **Operational defaults, not clinical standards.** Criticality tiers, safety stock, horizons, expiry buffers, and score weights are configurable policy values that need operational and pharmaceutical validation.
- **Forecasts are simple and transparent.** On the stable synthetic network a fixed 90-day mean has slightly lower pooled WAPE than the adaptive selection (2.50% against 2.65% on one held-out network). The adaptive method is used because it responds to demand changes and penalizes under-forecasting. The pessimistic estimate is a normal approximation, not a calibrated probability.
- **Heuristic redistribution.** Plans are constraint-checked heuristics, not a proven-optimal solver; Sandbox reports where a simpler strategy does as well or better.
- **Demand, replenishment, and transport assumptions.** Consumption history is the only demand signal: days when stock ran out count as a lower bound on demand, days with no record are excluded, and day-of-week effects are not modelled. Supplier lead times, travel times, transport costs, and route availability are estimates from the records, not live tracking. Only confirmed orders and approved transfers count as incoming supply; proposed transfers never do until they are approved.
- **People decide.** LASTMILE recommends; every transfer and order needs an authorized person.
- **Ask Lastmile.** Live Gemini generation has not been verified (the last check returned `UNAVAILABLE`), so production runs with Gemini disabled and answers with a labelled deterministic summary from the same read-only tools.
- **Read-only demo.** The public demo is a signed, two-hour guest session on an in-memory copy of the synthetic network. It cannot change records, submit or approve transfers, place orders, change policy, manage members, export or import data, run new scenarios, or reach Gemini; the server enforces each restriction.
- **Hosting limits.** On Vercel Hobby (free tier), guest scenario runs are disabled (precomputed results are shown instead), rate limits are held per server instance, and Neon runs on free compute.
- **Dependency maintenance.** A scoped override replaces the unused Firebase Firestore module's vulnerable `@grpc/grpc-js` 1.9.16 pin with 1.14.7. Production dependencies pass `pnpm audit --prod`. Development tooling still has transitive advisories; they are not suppressed, and resolving them requires separate compatibility work on Firebase CLI and Drizzle tooling.
- **Not clinical software.** Supply-chain decision support only; no patient information, no clinical validation, and no regulatory compliance claimed.

## Documentation

| Document                                  | Contents                                                                    |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| [Architecture](docs/architecture.md)      | End-to-end flow, modules, code layout, inventory integrity, technology      |
| [Methodology](docs/methodology.md)        | Forecasting, projection, deadlines, redistribution, procurement, benchmarks |
| [Dataset and provenance](docs/dataset.md) | How the Aaranya network was built, sources, reproduction                    |
| [Security and access](docs/security.md)   | Identity, roles, workspaces, access lifecycle, demo sessions, assistant     |
| [Deployment](docs/deployment.md)          | Configuration, local setup, real Firebase, operations, testing, Vercel      |
