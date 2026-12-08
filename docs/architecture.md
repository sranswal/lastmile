# Architecture

LASTMILE is one Next.js application (a modular monolith) on PostgreSQL, with Firebase Authentication for identity. This document covers the end-to-end flow, the modules, the code layout, and how inventory integrity is enforced. Security and access are in [security.md](security.md).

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

## Code organisation and integrity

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
- A signed-in account has no access until it accepts a single-use, expiring invitation sent to its verified email, or a network administrator approves its access request with an explicit role and facility.
- The person who submits a transfer or requests an order cannot approve or confirm it.
- Operational and simulated exploration records are kept in separate workspaces.

## Technology

Next.js 16, React 19, TypeScript 5.9, Tailwind CSS 4, PostgreSQL 17 (any standard PostgreSQL), Drizzle ORM and migrations, `pg`, Zod, Firebase Authentication (client SDK and Admin SDK), Google Gemini through `@google/genai`, Vitest, fast-check, Playwright with axe-core. Fonts (Manrope, Inter, IBM Plex Mono) are bundled locally.

## Brand and documentation assets

- `public/brand/`: the LASTMILE symbol (tile, dark, light, mono) and horizontal logo (light, dark, mono) as SVG.
- `src/app/` icon files (`icon.svg`, `favicon.ico`, `apple-icon.png`), `public/icons/` (PWA icons), and the Open Graph and Twitter images.
- `docs/assets/`: the README banner and the GitHub social preview image.
- `public/screenshots/`: product screenshots of the synthetic demo network, used by the landing page and the README.

Everything except the screenshots is generated from one geometry by `pnpm brand:assets` (`scripts/brand-assets.tsx`).
