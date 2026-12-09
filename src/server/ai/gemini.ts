import { FunctionCallingConfigMode, GoogleGenAI, ThinkingLevel, type Content } from "@google/genai";
import type { ModelClient } from "./assistant";

/*
 * Google Gemini, the only generative AI provider, through the Gemini Developer API
 * (generativelanguage.googleapis.com, selected by constructing the client with an API key only).
 * The API key is read from server-only environment variables, is never sent to the browser, and is
 * never logged. There is deliberately no default model: GEMINI_MODEL must name a model verified with
 * `pnpm ai:check`.
 */

export interface GeminiConfig {
  apiKey: string;
  model: string;
}

/** Below this, a request is not worth sending: the server would only report a deadline. */
const MIN_REQUEST_MS = 3_000;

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
    async generate({ system, contents, tools, signal, deadlineMs }) {
      // The SDK sends httpOptions.timeout to the server as its deadline (X-Server-Timeout), so it is
      // set to the time left in the whole interaction rather than a fixed per-call value.
      const timeout = Math.max(MIN_REQUEST_MS, Math.floor(deadlineMs ?? 20_000));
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
          // Explanations over tool results need little deliberation; low thinking keeps latency down.
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          temperature: 0.2,
          maxOutputTokens: 1_500,
          abortSignal: signal,
          httpOptions: { timeout },
        },
      });
      return {
        text: response.text,
        functionCalls: response.functionCalls?.map((c) => ({ name: c.name, args: c.args })),
        // Returned unchanged on the next turn: function-call parts carry thought signatures that
        // the API requires to be sent back.
        modelContent: response.candidates?.[0]?.content,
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
    return { ok: false, detail: classifyGeminiError(e) };
  }
}

/** Sanitized classification of a Gemini error, from its HTTP status and API status only. */
export function classifyGeminiError(e: unknown): string {
  const err = (e && typeof e === "object" ? e : {}) as {
    status?: number;
    message?: unknown;
    name?: string;
  };
  const api = /"status":\s*"([A-Z_]+)"/.exec(
    typeof err.message === "string" ? err.message : "",
  )?.[1];
  const label = api ? ` (${api})` : "";
  switch (err.status) {
    case 400:
      return `The request was rejected as invalid${label}`;
    case 401:
    case 403:
      return `The API key was rejected or lacks permission${label}`;
    case 404:
      return `The configured model is not available to this key${label}`;
    case 429:
      return `Quota or rate limit reached${label}`;
    case 503:
      return `Gemini is temporarily unavailable${label}`;
    case 504:
      return `Gemini did not finish within the deadline${label}`;
    default:
      if (err.status && err.status >= 500) return `Gemini returned a server error${label}`;
      return err.name === "AbortError" || err.name === "TimeoutError"
        ? "The request was stopped at the client time limit"
        : "Gemini could not be reached";
  }
}
