import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AccessRequestError,
  decideAccessRequest,
  listOwnRequests,
  listWorkspaceRequests,
  REQUESTS_PER_DAY,
  submitAccessRequest,
  withdrawAccessRequest,
  type AccessRequestInput,
} from "../../src/server/auth/access-requests";
import { ForbiddenError, type Actor } from "../../src/server/auth/permissions";
import {
  loadActor,
  loadUserByUid,
  upsertUser,
  type UserContext,
} from "../../src/server/auth/users";
import { workspaceReferenceTime } from "../../src/server/analytics/network";
import { createPool } from "../../src/server/db/pool";
import { testDatabaseUrl } from "./test-db";

let pool: Pool;

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    if (e instanceof AccessRequestError) return e.code;
    if (e instanceof ForbiddenError) return "FORBIDDEN";
    return (e as Error).message;
  }
};

async function account(): Promise<UserContext & { uid: string }> {
  const uid = `uid-${randomUUID()}`;
  await upsertUser(pool, { uid, email: `${uid.slice(4, 12)}@example.test`, emailVerified: true });
  return { ...(await loadUserByUid(pool, uid))!, uid };
}

async function facility(workspace: string) {
  return (
    await pool.query<{ id: string }>(
      "INSERT INTO facility (code, name, type, workspace) VALUES ($1,$1,'primary_health_centre',$2) RETURNING id",
      [`AR-${randomUUID().slice(0, 8)}`, workspace],
    )
  ).rows[0]!.id;
}

/** A network administrator of `workspace`, created directly so other suites' bootstraps are unaffected. */
async function admin(workspace: string): Promise<Actor> {
  const u = await account();
  await pool.query(
    "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,$2,'network_administrator',NULL)",
    [u.userId, workspace],
  );
  return (await loadActor(pool, (await loadUserByUid(pool, u.uid))!, workspace))!;
}

const request = (over: Partial<AccessRequestInput> = {}): AccessRequestInput => ({
  workspace: "exploration",
  displayName: "Asha Verma",
  organization: "Aaranya District Health Office",
  facilityNote: "Riverbend CHC",
  requestedRole: "inventory_operator",
  reason: "I manage the medicine store and record receipts each week.",
  ...over,
});

beforeAll(() => {
  pool = createPool(testDatabaseUrl(), 5);
});
afterAll(async () => {
  await pool.end();
});

describe("access requests", () => {
  it("records a pending request that grants nothing until approved with an explicit scope", async () => {
    const reviewer = await admin("exploration");
    const fac = await facility("exploration");
    const user = await account();
    const { id } = await submitAccessRequest(pool, user, request());
    expect((await loadUserByUid(pool, user.uid))!.workspaces).toEqual([]);
    const queue = await listWorkspaceRequests(pool, reviewer);
    const row = queue.find((r) => r.id === id)!;
    expect(row).toMatchObject({
      status: "pending",
      email: user.email,
      requestedRole: "inventory_operator",
    });

    await decideAccessRequest(pool, reviewer, {
      decision: "approve",
      requestId: id,
      role: "read_only_analyst",
      facilityId: fac,
      note: "Starting with read-only access.",
    });
    const actor = await loadActor(pool, (await loadUserByUid(pool, user.uid))!, "exploration");
    // The reviewer's choice is granted, not the requested role.
    expect(actor!.grants).toEqual([{ role: "read_only_analyst", facilityId: fac }]);
    const own = await listOwnRequests(pool, user.userId);
    expect(own[0]).toMatchObject({ status: "approved", grantedRole: "read_only_analyst" });
    const audit = await pool.query(
      "SELECT action, actor_user_id FROM audit_event WHERE entity_type = 'access_request' AND entity_id = $1 ORDER BY id",
      [id],
    );
    expect(audit.rows.map((r) => r.action)).toEqual([
      "access_request.submitted",
      "access_request.approved",
    ]);
    expect(audit.rows[0].actor_user_id).toBe(user.userId);
    expect(audit.rows[1].actor_user_id).toBe(reviewer.userId);
  });

  it("refuses duplicates, existing members, and more than the daily limit", async () => {
    const user = await account();
    await submitAccessRequest(pool, user, request());
    expect(await code(submitAccessRequest(pool, user, request()))).toBe("ALREADY_PENDING");
    await submitAccessRequest(pool, user, request({ workspace: "operational" }));
    const mine = await listOwnRequests(pool, user.userId);
    for (const r of mine) await withdrawAccessRequest(pool, user, r.id);
    // Withdrawn requests still count toward the rolling daily limit.
    await submitAccessRequest(pool, user, request());
    expect(REQUESTS_PER_DAY).toBe(3);
    const after = await listOwnRequests(pool, user.userId);
    await withdrawAccessRequest(pool, user, after.find((r) => r.status === "pending")!.id);
    expect(await code(submitAccessRequest(pool, user, request()))).toBe("TOO_MANY");

    const member = await account();
    const fac = await facility("operational");
    await pool.query(
      "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,'operational','read_only_analyst',$2)",
      [member.userId, fac],
    );
    expect(
      await code(submitAccessRequest(pool, member, request({ workspace: "operational" }))),
    ).toBe("ALREADY_MEMBER");
  });

  it("validates input and never trusts identity from the form", async () => {
    const user = await account();
    expect(await code(submitAccessRequest(pool, user, request({ reason: "short" })))).toBe(
      "INVALID",
    );
    expect(
      await code(
        submitAccessRequest(
          pool,
          user,
          request({ requestedRole: "network_administrator" as never }),
        ),
      ),
    ).toBe("INVALID");
    expect(
      await code(submitAccessRequest(pool, user, request({ workspace: "guest" as never }))),
    ).toBe("INVALID");
    const { id } = await submitAccessRequest(pool, user, {
      ...request(),
      // Extra fields such as an email are ignored; the stored email is the verified account's.
      ...({ email: "someone-else@example.test" } as object),
    });
    const row = (await listOwnRequests(pool, user.userId)).find((r) => r.id === id)!;
    expect(row.email).toBe(user.email);
  });

  it("allows only network administrators of that workspace to decide, never their own request", async () => {
    const reviewer = await admin("operational");
    const fac = await facility("operational");
    const user = await account();
    const { id } = await submitAccessRequest(pool, user, request({ workspace: "operational" }));

    const otherAdmin = await admin("exploration");
    expect(
      await code(decideAccessRequest(pool, otherAdmin, { decision: "reject", requestId: id })),
    ).toBe("NOT_PENDING");
    const analyst: Actor = {
      ...reviewer,
      grants: [{ role: "read_only_analyst", facilityId: fac }],
    };
    expect(await code(listWorkspaceRequests(pool, analyst))).toBe("FORBIDDEN");
    expect(
      await code(decideAccessRequest(pool, analyst, { decision: "reject", requestId: id })),
    ).toBe("FORBIDDEN");
    expect(
      await code(
        decideAccessRequest(
          pool,
          { ...reviewer, guest: true },
          { decision: "reject", requestId: id },
        ),
      ),
    ).toBe("FORBIDDEN");
    // Network administration cannot be granted through a request, and a facility is required.
    expect(
      await code(
        decideAccessRequest(pool, reviewer, {
          decision: "approve",
          requestId: id,
          role: "network_administrator" as never,
          facilityId: fac,
        }),
      ),
    ).toBe("INVALID");
    // A facility from another workspace is refused.
    const foreign = await facility("exploration");
    expect(
      await code(
        decideAccessRequest(pool, reviewer, {
          decision: "approve",
          requestId: id,
          role: "inventory_operator",
          facilityId: foreign,
        }),
      ),
    ).toBe("FORBIDDEN");

    // An administrator's own request (here, for another workspace) must be decided by someone else.
    const both = await account();
    await pool.query(
      "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,'operational','network_administrator',NULL)",
      [both.userId],
    );
    const own = await submitAccessRequest(pool, both, request({ workspace: "exploration" }));
    await pool.query(
      "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,'exploration','network_administrator',NULL)",
      [both.userId],
    );
    const bothActor = (await loadActor(
      pool,
      (await loadUserByUid(pool, both.uid))!,
      "exploration",
    ))!;
    expect(
      await code(decideAccessRequest(pool, bothActor, { decision: "reject", requestId: own.id })),
    ).toBe("FORBIDDEN");
    await decideAccessRequest(pool, reviewer, {
      decision: "reject",
      requestId: id,
      note: "Not part of this network.",
    });
    expect(
      await code(decideAccessRequest(pool, reviewer, { decision: "reject", requestId: id })),
    ).toBe("NOT_PENDING");
    expect((await loadUserByUid(pool, user.uid))!.workspaces).toEqual([]);
    expect((await listOwnRequests(pool, user.userId))[0]).toMatchObject({
      status: "rejected",
      decisionNote: "Not part of this network.",
    });
  });

  it("does not approve disabled accounts, and decided requests cannot be edited or deleted", async () => {
    const reviewer = await admin("exploration");
    const fac = await facility("exploration");
    const user = await account();
    const { id } = await submitAccessRequest(pool, user, request());
    await pool.query("UPDATE app_user SET status = 'disabled' WHERE id = $1", [user.userId]);
    expect(
      await code(
        decideAccessRequest(pool, reviewer, {
          decision: "approve",
          requestId: id,
          role: "read_only_analyst",
          facilityId: fac,
        }),
      ),
    ).toBe("INVALID");
    await decideAccessRequest(pool, reviewer, { decision: "reject", requestId: id });
    await expect(
      pool.query("UPDATE access_request SET status = 'approved' WHERE id = $1", [id]),
    ).rejects.toThrow(/cannot be changed/);
    await expect(pool.query("DELETE FROM access_request WHERE id = $1", [id])).rejects.toThrow(
      /cannot be deleted/,
    );
  });

  it("allows a reference time only for the exploration workspace", async () => {
    await expect(
      pool.query(
        "INSERT INTO workspace_setting (workspace, reference_at) VALUES ('operational', now()) ON CONFLICT (workspace) DO UPDATE SET reference_at = now()",
      ),
    ).rejects.toThrow(/workspace_setting_synthetic_only_exploration/);
    expect(await workspaceReferenceTime(pool, "operational")).toBeNull();
  });
});
