import type { Pool } from "pg";
import type { TransferStatus } from "./lifecycle";

export interface TransferSummary {
  id: string;
  seq: number;
  status: TransferStatus;
  quantity: number;
  outcome: string;
  medicine: { id: string; code: string; name: string; strength: string; unit: string };
  donor: { id: string; code: string; name: string };
  recipient: { id: string; code: string; name: string };
  expectedArrival: Date;
  transitHours: number;
  transportCost: number;
  policyVersion: string;
  proposedBy: { id: string; email: string };
  decidedBy: { id: string; email: string } | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  dispatchedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  dispatched: number;
  received: number;
  lost: number;
}

export interface TransferLineView {
  id: number;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  dispatched: number;
  received: number;
  lost: number;
  outstanding: number;
}

export interface AuditView {
  id: number;
  at: Date;
  actor: string;
  action: string;
  detail: unknown;
}

const SELECT = `
  SELECT o.id, o.seq, o.status, o.quantity, o.outcome, o.expected_arrival, o.transit_hours, o.transport_cost, o.policy_version,
         o.decided_at, o.decision_note, o.dispatched_at, o.created_at, o.updated_at,
         m.id AS m_id, m.code AS m_code, m.name AS m_name, m.strength AS m_strength, m.unit AS m_unit,
         d.id AS d_id, d.code AS d_code, d.name AS d_name,
         r.id AS r_id, r.code AS r_code, r.name AS r_name,
         pu.id AS p_id, pu.email AS p_email, du.id AS dec_id, du.email AS dec_email,
         coalesce(sum(l.dispatched_quantity), 0)::int AS dispatched,
         coalesce(sum(l.received_quantity), 0)::int AS received,
         coalesce(sum(l.lost_quantity), 0)::int AS lost
    FROM transfer_order o
    JOIN medicine m ON m.id = o.medicine_id
    JOIN facility d ON d.id = o.donor_facility_id
    JOIN facility r ON r.id = o.recipient_facility_id
    JOIN app_user pu ON pu.id = o.proposed_by
    LEFT JOIN app_user du ON du.id = o.decided_by
    LEFT JOIN transfer_line l ON l.transfer_id = o.id`;

interface TransferRow {
  id: string;
  outcome: string;
  policy_version: string;
  m_id: string;
  m_code: string;
  m_name: string;
  m_strength: string;
  m_unit: string;
  d_id: string;
  d_code: string;
  d_name: string;
  r_id: string;
  r_code: string;
  r_name: string;
  p_id: string;
  p_email: string;
  seq: number;
  quantity: number;
  dispatched: number;
  received: number;
  lost: number;
  expected_arrival: Date;
  created_at: Date;
  updated_at: Date;
  decided_at: Date | null;
  dispatched_at: Date | null;
  dec_id: string | null;
  dec_email: string | null;
  decision_note: string | null;
  transit_hours: string | number;
  transport_cost: string | number;
  status: TransferStatus;
}

function map(r: TransferRow): TransferSummary {
  return {
    id: r.id,
    seq: r.seq,
    status: r.status,
    quantity: r.quantity,
    outcome: r.outcome,
    medicine: {
      id: r.m_id,
      code: r.m_code,
      name: r.m_name,
      strength: r.m_strength,
      unit: r.m_unit,
    },
    donor: { id: r.d_id, code: r.d_code, name: r.d_name },
    recipient: { id: r.r_id, code: r.r_code, name: r.r_name },
    expectedArrival: r.expected_arrival,
    transitHours: Number(r.transit_hours),
    transportCost: Number(r.transport_cost),
    policyVersion: r.policy_version,
    proposedBy: { id: r.p_id, email: r.p_email },
    decidedBy: r.dec_id ? { id: r.dec_id, email: r.dec_email ?? "" } : null,
    decidedAt: r.decided_at,
    decisionNote: r.decision_note,
    dispatchedAt: r.dispatched_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    dispatched: r.dispatched,
    received: r.received,
    lost: r.lost,
  };
}

export async function listTransfers(
  pool: Pool,
  workspace: string,
  opts: { limit?: number } = {},
): Promise<TransferSummary[]> {
  const { rows } = await pool.query<TransferRow>(
    `${SELECT} WHERE o.workspace = $1 GROUP BY o.id, m.id, d.id, r.id, pu.id, du.id
      ORDER BY CASE WHEN o.status IN ('pending_approval','reserved','dispatched','in_transit','delivered') THEN 0 ELSE 1 END, o.seq DESC
      LIMIT $2`,
    [workspace, opts.limit ?? 200],
  );
  return rows.map(map);
}

export async function getTransfer(pool: Pool, workspace: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await pool.query<TransferRow>(
    `${SELECT} WHERE o.workspace = $1 AND o.id = $2 GROUP BY o.id, m.id, d.id, r.id, pu.id, du.id`,
    [workspace, id],
  );
  if (!rows[0]) return null;
  const lines = await pool.query<{
    id: number;
    batch_number: string;
    expiry_date: string;
    quantity: number;
    dispatched_quantity: number;
    received_quantity: number;
    lost_quantity: number;
  }>(
    "SELECT id, batch_number, expiry_date, quantity, dispatched_quantity, received_quantity, lost_quantity FROM transfer_line WHERE transfer_id = $1 ORDER BY expiry_date, id",
    [id],
  );
  const audit = await pool.query<{
    id: number;
    at: Date;
    actor_label: string;
    action: string;
    detail: unknown;
  }>(
    "SELECT id, at, actor_label, action, detail FROM audit_event WHERE entity_type = 'transfer' AND entity_id = $1 ORDER BY id",
    [id],
  );
  const proposal = await pool.query<{ proposal: unknown }>(
    "SELECT proposal FROM transfer_order WHERE id = $1",
    [id],
  );
  return {
    transfer: map(rows[0]),
    lines: lines.rows.map<TransferLineView>((l) => ({
      id: l.id,
      batchNumber: l.batch_number,
      expiryDate: l.expiry_date,
      quantity: l.quantity,
      dispatched: l.dispatched_quantity,
      received: l.received_quantity,
      lost: l.lost_quantity,
      outstanding: l.dispatched_quantity - l.received_quantity - l.lost_quantity,
    })),
    audit: audit.rows.map<AuditView>((a) => ({
      id: a.id,
      at: a.at,
      actor: a.actor_label,
      action: a.action,
      detail: a.detail,
    })),
    proposal: proposal.rows[0]!.proposal,
  };
}
