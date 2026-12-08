import { WAREHOUSE_TOKEN, type Scenario } from "./sandbox";

/**
 * Ready-made crisis scenarios for a simulated network. Each runs through the real engines. They
 * name medicines by code and the district store by token, so they apply to any simulated network.
 */
export const PRESETS: { id: string; title: string; description: string; scenario: Scenario }[] = [
  {
    id: "oxytocin-surge",
    title: "Obstetric demand surge",
    description: "Oxytocin demand doubles at every facility.",
    scenario: {
      name: "Obstetric demand surge",
      events: [{ type: "demand_surge", facility: "*", medicine: "OXY", multiplier: 2 }],
      horizonDays: 28,
      paths: 50,
      seed: 1,
    },
  },
  {
    id: "diarrhoea-outbreak",
    title: "Seasonal diarrhoea outbreak",
    description: "Oral rehydration salts and zinc demand rise 2.5 times across the network.",
    scenario: {
      name: "Seasonal diarrhoea outbreak",
      events: [
        { type: "demand_surge", facility: "*", medicine: "ORS", multiplier: 2.5 },
        { type: "demand_surge", facility: "*", medicine: "ZNC", multiplier: 2.5 },
      ],
      horizonDays: 28,
      paths: 50,
      seed: 2,
    },
  },
  {
    id: "supplier-delay",
    title: "Supplier delivery delay",
    description: "Every confirmed order arrives 14 days late.",
    scenario: {
      name: "Supplier delivery delay",
      events: [{ type: "supplier_delay", medicine: "*", delayDays: 14 }],
      horizonDays: 28,
      paths: 50,
      seed: 3,
    },
  },
  {
    id: "cold-chain-failure",
    title: "Cold-chain supplier failure",
    description:
      "Insulin and oxytocin orders are cancelled, and the district store loses 30% of its insulin.",
    scenario: {
      name: "Cold-chain supplier failure",
      events: [
        { type: "supplier_failure", medicine: "INS" },
        { type: "supplier_failure", medicine: "OXY" },
        { type: "inventory_loss", facility: WAREHOUSE_TOKEN, medicine: "INS", fraction: 0.3 },
      ],
      horizonDays: 28,
      paths: 50,
      seed: 4,
    },
  },
  {
    id: "hub-cut-off",
    title: "District store cut off",
    description:
      "All routes to and from the district store close, and only 5 transfers can be run.",
    scenario: {
      name: "District store cut off",
      events: [
        { type: "route_closure", facility: WAREHOUSE_TOKEN },
        { type: "transfer_capacity", maxTransfers: 5 },
      ],
      horizonDays: 28,
      paths: 50,
      seed: 5,
    },
  },
];
