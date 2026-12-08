"use server";

import { z } from "zod";
import { askLastmile, type AssistantAnswer, type Turn } from "@/server/ai/assistant";
import { createGeminiClient, geminiConfig } from "@/server/ai/gemini";
import { getPlan, getProcurement, getRescue, getSnapshot } from "@/server/analytics/load";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listTransfers } from "@/server/transfers/queries";
import { allow as allowRate, GUEST_LIMITS } from "@/server/rate-limit";

const Input = z.object({
  question: z.string().trim().min(1).max(1000),
  history: z
    .array(z.object({ role: z.enum(["user", "model"]), text: z.string().max(6000) }))
    .max(12)
    .default([]),
});

// Per-user request budget for this server process, to bound model usage.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 8;
const recent = new Map<string, number[]>();

function allow(userId: string): boolean {
  const now = Date.now();
  const times = (recent.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length >= MAX_PER_WINDOW) return false;
  times.push(now);
  recent.set(userId, times);
  return true;
}

export async function askAction(input: {
  question: string;
  history: { role: "user" | "model"; text: string }[];
}): Promise<AssistantAnswer> {
  const actor = await requireActor();
  const parsed = Input.safeParse(input);
  if (!parsed.success) {
    return {
      mode: "deterministic",
      model: null,
      answer: "Ask a question of up to 1,000 characters.",
      notice: null,
      toolsUsed: [],
      links: [],
    };
  }
  const [snapshot, plan, procurement, transfers, rescue] = await Promise.all([
    getSnapshot(),
    getPlan(),
    getProcurement(),
    listTransfers(getPool(), actor.workspace),
    getRescue(),
  ]);
  const ctx = { actor, snapshot, plan, procurement, transfers, rescue };
  if (actor.guest) {
    // Guests never reach Gemini, so they cannot consume the deployment's model quota.
    if (!allowRate(`guest-ask:${actor.userId}`, GUEST_LIMITS.questionsPerMinute, 60_000))
      return {
        mode: "deterministic",
        model: null,
        answer: "Too many questions in the last minute. Try again shortly.",
        notice: null,
        toolsUsed: [],
        links: [],
      };
    return askLastmile(parsed.data.question, ctx, {
      client: null,
      history: parsed.data.history.map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
      unavailableReason: geminiConfig()
        ? "The demo uses the built-in summary; generative answers are for signed-in members."
        : "The demo uses the built-in summary; generative AI is not enabled on this deployment.",
    });
  }
  const cfg = geminiConfig();
  const history: Turn[] = parsed.data.history.map((h) => ({
    role: h.role,
    parts: [{ text: h.text }],
  }));
  if (cfg && !allow(actor.userId)) {
    return askLastmile(parsed.data.question, ctx, {
      client: null,
      unavailableReason: "You have reached the question limit for this minute.",
    });
  }
  return askLastmile(parsed.data.question, ctx, {
    client: cfg ? createGeminiClient(cfg) : null,
    history,
    unavailableReason: "Gemini is not configured (GEMINI_API_KEY and GEMINI_MODEL).",
  });
}
