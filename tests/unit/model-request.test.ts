import { describe, expect, it, vi } from "vitest";
import { callWithRetry } from "../../src/server/ai/model-request";
import { classifyGeminiError } from "../../src/server/ai/gemini";
import type { ModelClient } from "../../src/server/ai/contracts";

const request = (signal: AbortSignal, deadlineMs = 45_000) => ({
  system: "test",
  contents: [],
  tools: [],
  signal,
  deadlineMs,
});

describe("model request deadline", () => {
  it("settles on cancellation even if the provider ignores its signal", async () => {
    const controller = new AbortController();
    const generate = vi.fn<ModelClient["generate"]>(() => new Promise(() => {}));
    const client: ModelClient = { model: "test", generate };
    const result = callWithRetry(client, request(controller.signal));
    const check = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await Promise.resolve();
    expect(generate).toHaveBeenCalledTimes(1);
    controller.abort();
    await check;
  });

  it("does not retry when the failed request exhausted the budget", async () => {
    let now = 0;
    const error = { status: 503 };
    const generate = vi.fn(async () => {
      now = 40_000;
      throw error;
    });
    await expect(
      callWithRetry({ model: "test", generate }, request(new AbortController().signal), () => now),
    ).rejects.toBe(error);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("deducts request time and backoff before the single retry", async () => {
    const generate = vi
      .fn<ModelClient["generate"]>()
      .mockRejectedValueOnce({ status: 429 })
      .mockResolvedValueOnce({ text: "ok" });
    // Inject a clock so the remaining deadline is deterministic without mocking Node's timers.
    const now = vi
      .fn<() => number>()
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(10_000)
      .mockReturnValue(11_000);
    const result = await callWithRetry(
      { model: "test", generate },
      request(new AbortController().signal),
      now,
    );
    expect(result.text).toBe("ok");
    expect(generate.mock.calls[1]![0].deadlineMs).toBe(34_000);
  });

  it.each([null, undefined, "secret", { message: 42 }, { message: "API key: secret" }])(
    "sanitizes nonstandard failures: %j",
    (error) => {
      expect(classifyGeminiError(error)).toBe("Gemini could not be reached");
    },
  );
});
