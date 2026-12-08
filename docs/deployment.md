# Setup, configuration, and deployment

Everything needed to run LASTMILE locally, configure it against real services, test it, and deploy it.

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
- Signed out, `/` shows the public landing page and `/pulse` redirects to `/sign-in`; `/api/export/inventory.csv` returns 401.
- **Explore the demo** starts a read-only demo session; Admin redirects to sign-in and exports return 403 in the demo.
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
