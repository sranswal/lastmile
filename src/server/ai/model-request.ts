import { setTimeout as delay } from "node:timers/promises";
import type { ModelClient, ModelReply } from "./contracts";

const RETRY_DELAY_MS = 1_000;
type Request = Parameters<ModelClient["generate"]>[0];

/** Enforce cancellation even when a provider fails to settle its request on abort. */
function generate(client: ModelClient, req: Request): Promise<ModelReply> {
  req.signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(req.signal.reason);
    req.signal.addEventListener("abort", abort, { once: true });
    Promise.resolve()
      .then(() => {
        req.signal.throwIfAborted();
        return client.generate(req);
      })
      .then(resolve, reject)
      .finally(() => req.signal.removeEventListener("abort", abort));
  });
}

/** One retry for transient failures, charged to the same interaction deadline. */
export async function callWithRetry(
  client: ModelClient,
  req: Request,
  now = Date.now,
): Promise<ModelReply> {
  const deadline = now() + (req.deadlineMs ?? Infinity);
  try {
    return await generate(client, req);
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error ? error.status : null;
    if (
      (status !== 429 && status !== 503) ||
      req.signal.aborted ||
      deadline - now() - RETRY_DELAY_MS <= 5_000
    )
      throw error;
    await delay(RETRY_DELAY_MS, undefined, { signal: req.signal });
    const left = deadline - now();
    if (left <= 5_000) throw error;
    return generate(client, { ...req, deadlineMs: left });
  }
}
