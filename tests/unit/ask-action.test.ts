import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  actor: { userId: "guest", workspace: "guest", guest: true },
  pool: vi.fn(() => {
    throw new Error("Guests must not open a database connection");
  }),
  ask: vi.fn(async () => ({ answer: "summary" })),
}));
vi.mock("../../src/server/auth/session", () => ({ requireActor: async () => mocks.actor }));
vi.mock("../../src/server/db/pool", () => ({ getPool: mocks.pool }));
vi.mock("../../src/server/analytics/load", () => ({
  getSnapshot: async () => ({}),
  getPlan: async () => ({}),
  getProcurement: async () => [],
  getRescue: async () => [],
}));
vi.mock("../../src/server/ai/assistant", () => ({ askLastmile: mocks.ask }));
vi.mock("../../src/server/ai/gemini", () => ({
  geminiConfig: () => null,
  createGeminiClient: () => {
    throw new Error("No live Gemini");
  },
}));
import { askAction } from "../../src/app/actions/ask";

beforeEach(() => vi.clearAllMocks());
describe("guest assistant boundary", () => {
  it("answers from memory without opening PostgreSQL or enabling Gemini", async () => {
    await askAction({ question: "Which shortages need attention?", history: [] });
    expect(mocks.pool).not.toHaveBeenCalled();
    expect(mocks.ask).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ transfers: [] }),
      expect.objectContaining({ client: null }),
    );
  });
  it("rejects oversized questions before invoking the assistant", async () => {
    const result = await askAction({ question: "x".repeat(1001), history: [] });
    expect(result.answer).toContain("1,000");
    expect(mocks.ask).not.toHaveBeenCalled();
    expect(mocks.pool).not.toHaveBeenCalled();
  });
});
