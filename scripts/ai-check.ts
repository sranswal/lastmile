import "dotenv/config";
import { parseArgs } from "node:util";
import {
  checkGeminiModel,
  classifyGeminiError,
  createGeminiClient,
  geminiConfig,
} from "../src/server/ai/gemini";

/*
 * Verifies the Gemini configuration without printing the key.
 *   pnpm ai:check          model metadata only (no generation)
 *   pnpm ai:check --ping   also one minimal generation request
 */
const { values } = parseArgs({ options: { ping: { type: "boolean", default: false } } });
const cfg = geminiConfig();
if (!cfg) {
  console.error(
    "GEMINI_API_KEY and GEMINI_MODEL must both be set in .env. Ask Lastmile uses its deterministic summary until they are.",
  );
  process.exit(1);
}
const result = await checkGeminiModel(cfg);
console.log(result.ok ? `OK  ${result.detail}` : `FAIL ${result.detail}`);
if (!result.ok) process.exit(2);
if (values.ping) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 65_000);
  try {
    const reply = await createGeminiClient(cfg).generate({
      system: "Reply with the single word: ready",
      contents: [{ role: "user", parts: [{ text: "Status?" }] }],
      tools: [],
      signal: controller.signal,
      deadlineMs: 60_000,
    });
    console.log(
      reply.text
        ? `OK  generation responded (${reply.text.trim().slice(0, 20)})`
        : "FAIL empty generation response",
    );
  } catch (e) {
    console.log(`FAIL generation request: ${classifyGeminiError(e)}`);
    process.exit(2);
  } finally {
    clearTimeout(timer);
  }
}
