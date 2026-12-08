# Intelligence methodology

How LASTMILE forecasts demand, projects stock, sets deadlines, plans redistribution and procurement, scores facilities, and how it was benchmarked. Every figure in the product comes from these deterministic services; the assistant only explains them.

## Methods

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
