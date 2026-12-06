import { FunctionCallingConfigMode, GoogleGenAI, type Content } from "@google/genai";
import type { ModelClient } from "./assistant";

/*
 * Google Gemini, the only generative AI provider. The API key is read from server-only environment
 * variables, is never sent to the browser, and is never logged. There is deliberately no default
 * model: GEMINI_MODEL must name a model verified with `pnpm ai:check`.
 */

export interface GeminiConfig {
  apiKey: string;
  model: string;
}

export function geminiConfig(env: NodeJS.ProcessEnv = process.env): GeminiConfig | null {
  // GEMINI_ENABLED=false turns the provider off even when credentials are present (used by browser tests).
  if (env.GEMINI_ENABLED?.trim().toLowerCase() === "false") return null;
  const apiKey = env.GEMINI_API_KEY?.trim();
  const model = env.GEMINI_MODEL?.trim();
  if (!apiKey || !model) return null;
  return { apiKey, model };
}

export function createGeminiClient(cfg: GeminiConfig): ModelClient {
  const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
  return {
    model: cfg.model,
    async generate({ system, contents, tools, signal }) {
      const response = await ai.models.generateContent({
        model: cfg.model,
        contents: contents as Content[],
        config: {
          systemInstruction: system,
          ...(tools.length > 0
            ? {
                tools: [{ functionDeclarations: tools }],
                toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO } },
              }
            : {}),
          temperature: 0.2,
          maxOutputTokens: 1_500,
          abortSignal: signal,
          httpOptions: { timeout: 20_000 },
        },
      });
      return {
        text: response.text,
        functionCalls: response.functionCalls?.map((c) => ({ name: c.name, args: c.args })),
      };
    },
  };
}

/** Confirms the configured model exists and supports content generation. A metadata call only. */
export async function checkGeminiModel(
  cfg: GeminiConfig,
): Promise<{ ok: boolean; detail: string }> {
  const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
  try {
    const m = await ai.models.get({ model: cfg.model });
    const actions = m.supportedActions ?? [];
    if (!actions.includes("generateContent"))
      return {
        ok: false,
        detail: `${cfg.model} does not support generateContent (supports: ${actions.join(", ") || "unknown"})`,
      };
    return {
      ok: true,
      detail: `${m.name ?? cfg.model}: ${m.displayName ?? ""} supports generateContent; input limit ${m.inputTokenLimit ?? "unknown"} tokens`,
    };
  } catch (e) {
    const status = (e as { status?: number }).status;
    return {
      ok: false,
      detail:
        status === 404
          ? `Model ${cfg.model} was not found`
          : status === 400 || status === 403 || status === 401
            ? "The API key was rejected"
            : "Gemini could not be reached",
    };
  }
}
