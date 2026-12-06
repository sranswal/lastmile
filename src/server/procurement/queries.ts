import type { Pool } from "pg";

export interface OrderView {
  id: number;
  poNumber: string;
  status: string;
  quantity: number;
  received: number;
  unitCost: number | null;
  orderedOn: string;
  expectedOn: string;
  note: string | null;
  facility: { id: string; code: string; name: string };
  medicine: { id: string; code: string; name: string; strength: string; unit: string };
  supplier: { id: string; name: string };
  requestedBy: string | null;
  requestedById: string | null;
  confirmedBy: string | null;
  confirmedAt: Date | null;
  recommendation: unknown;
}

const SELECT = `
  SELECT p.id, p.po_number, p.status, p.quantity, p.received_quantity, p.unit_cost::float8 AS unit_cost, p.ordered_on, p.expected_on, p.note,
         p.recommendation, p.confirmed_at,
         f.id AS f_id, f.code AS f_code, f.name AS f_name,
         m.id AS m_id, m.code AS m_code, m.name AS m_name, m.strength AS m_strength, m.unit AS m_unit,
         s.id AS s_id, s.name AS s_name,
         ru.id AS ru_id, ru.email AS ru_email, cu.email AS cu_email
    FROM purchase_order p
    JOIN facility f ON f.id = p.facility_id
    JOIN medicine m ON m.id = p.medicine_id
    JOIN supplier s ON s.id = p.supplier_id
    LEFT JOIN app_user ru ON ru.id = p.requested_by
    LEFT JOIN app_user cu ON cu.id = p.confirmed_by`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const map = (r: any): OrderView => ({
  id: r.id,
  poNumber: r.po_number,
  status: r.status,
  quantity: r.quantity,
  received: r.received_quantity,
  unitCost: r.unit_cost,
  orderedOn: r.ordered_on,
  expectedOn: r.expected_on,
  note: r.note,
  facility: { id: r.f_id, code: r.f_code, name: r.f_name },
  medicine: { id: r.m_id, code: r.m_code, name: r.m_name, strength: r.m_strength, unit: r.m_unit },
  supplier: { id: r.s_id, name: r.s_name },
  requestedBy: r.ru_email,
  requestedById: r.ru_id,
  confirmedBy: r.cu_email,
  confirmedAt: r.confirmed_at,
  recommendation: r.recommendation,
});

export async function listOrders(
  pool: Pool,
  workspace: string,
  statuses = ["requested", "confirmed", "delayed"],
): Promise<OrderView[]> {
  const { rows } = await pool.query(
    `${SELECT} WHERE f.workspace = $1 AND p.status = ANY($2::text[]) ORDER BY p.expected_on, p.id`,
    [workspace, statuses],
  );
  return rows.map(map);
}

export async function getOrder(
  pool: Pool,
  workspace: string,
  id: number,
): Promise<OrderView | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const { rows } = await pool.query(`${SELECT} WHERE f.workspace = $1 AND p.id = $2`, [
    workspace,
    id,
  ]);
  return rows[0] ? map(rows[0]) : null;
}
