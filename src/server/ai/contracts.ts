export type Part =
  | { text: string }
  | { functionCall: { name: string; args?: unknown } }
  | { functionResponse: { name: string; response: Record<string, unknown> } };

export interface Turn {
  role: "user" | "model";
  parts: Part[];
}

export interface FunctionDecl {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}

export interface ModelReply {
  text?: string;
  functionCalls?: { name?: string; args?: unknown }[];
  /**
   * The model's turn exactly as returned. It is sent back unchanged so provider metadata on
   * function-call parts (such as thought signatures) is preserved.
   */
  modelContent?: unknown;
}

export interface ModelClient {
  readonly model: string;
  generate(req: {
    system: string;
    contents: Turn[];
    tools: FunctionDecl[];
    signal: AbortSignal;
    /** Milliseconds left in the whole interaction; used as the request deadline. */
    deadlineMs?: number;
  }): Promise<ModelReply>;
}

export interface AssistantAnswer {
  mode: "gemini" | "deterministic";
  model: string | null;
  answer: string;
  /** Why the deterministic summary was used, when it was. */
  notice: string | null;
  toolsUsed: string[];
  links: { label: string; href: string }[];
}

export const LIMITS = {
  maxToolRounds: 5,
  maxToolCallsPerRound: 4,
  totalTimeoutMs: 45_000,
  maxQuestionChars: 1_000,
  maxAnswerChars: 6_000,
  maxHistoryTurns: 6,
};
