# Dataset and provenance

Everything in the exploration workspace and the public demo is synthetic. This document describes how the Aaranya demonstration network was built, which public references informed its structure, and how to reproduce it.

## Aaranya and Northfield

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

## Seeding locally

```bash
pnpm db:up        # start PostgreSQL in Docker (skip if you use your own)
pnpm db:migrate   # apply migrations
pnpm db:seed      # load the simulated network into the exploration workspace
```

`pnpm db:seed` loads a fictional district network into the **exploration** workspace. Every record is marked simulated, and the interface labels it as simulated. The network has 12 facilities (a district hub, a district hospital, 2 sub-district hospitals, 3 community health centres, and 5 primary health centres), 20 essential medicines, and 120 days of history. The data is deterministic for a given `--seed` and `--as-of` date.

The seed refuses to run when facilities already exist. With `--allow-existing` it only adds the network alongside existing data, and it never modifies or deletes records.

The seeded situations include rising demand, stockout-censored history, data gaps, a stale facility, near-expiry and expired stock, quarantined stock, an incompatible formulation, closed and slow routes, and a delayed supplier order. The engines find these from the records; nothing in the interface is hard-coded to them.
