import { LIMITS, type ModelReply, type Part, type Turn } from "./contracts";
import { runTool, type ToolContext } from "./tools";

export type ToolCall = { name: string; args?: unknown };

export function modelTurn(reply: ModelReply, calls: ToolCall[]): Turn {
  const raw = reply.modelContent as { role?: string; parts?: unknown[] } | undefined;
  // Preserve provider metadata, including thought signatures, without reconstructing its parts.
  if (raw?.role === "model" && Array.isArray(raw.parts)) return raw as Turn;
  return { role: "model", parts: calls.map((call) => ({ functionCall: call })) };
}

/** Every call receives a response, including refused calls beyond the execution budget. */
export function executeCalls(ctx: ToolContext, calls: ToolCall[]) {
  const toolsUsed: string[] = [];
  const links = new Map<string, { label: string; href: string }>();
  let successful = 0;
  const parts: Part[] = calls.map((call, index) => {
    if (index >= LIMITS.maxToolCallsPerRound)
      return {
        functionResponse: {
          name: call.name,
          response: {
            data: { error: "Too many tool calls in one step; ask for fewer at a time." },
          },
        },
      };
    const result = runTool(ctx, call.name, call.args);
    toolsUsed.push(call.name);
    for (const link of result.links) links.set(link.href, link);
    if (!(result.data && typeof result.data === "object" && "error" in result.data)) successful++;
    return { functionResponse: { name: call.name, response: { data: result.data } } };
  });
  return { parts, toolsUsed, links, successful };
}
