import { z } from 'zod';
import type { ConversationScope } from '@/domain/agent/scope';
import { AGENT_TOOLS } from '@/services/agent-tools/registry';
import type { ToolSpec } from '../model';
import { SCOPE_TOOL_DESCRIPTION, SCOPE_TOOL_NAME, scopeUpdateInput } from '../scope-tool';

const DATA_TOOL_SPECS: ToolSpec[] = AGENT_TOOLS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  parameters: z.toJSONSchema(tool.input, { io: 'input' }) as Record<string, unknown>,
}));

const SCOPE_TOOL_SPEC: ToolSpec = {
  name: SCOPE_TOOL_NAME,
  description: SCOPE_TOOL_DESCRIPTION,
  parameters: z.toJSONSchema(scopeUpdateInput, { io: 'input' }) as Record<string, unknown>,
};

export const TOOL_SPECS: readonly ToolSpec[] = [...DATA_TOOL_SPECS, SCOPE_TOOL_SPEC];

/** Top-level argument names each data tool accepts, read from its own schema. */
const ACCEPTED_FIELDS = new Map(
  DATA_TOOL_SPECS.map((spec) => [
    spec.name,
    new Set(Object.keys((spec.parameters as { properties?: object }).properties ?? {})),
  ]),
);

export function isDataTool(name: string): boolean {
  return ACCEPTED_FIELDS.has(name);
}

/** Fields of the current scope a data tool accepts, filled in only when the call omits them. */
export function applyScope(name: string, input: unknown, scope: ConversationScope): unknown {
  // The registry treats a null argument as an empty object. Apply scope first.
  if (input === null) input = {};
  if (typeof input !== 'object' || Array.isArray(input)) return input;
  const accepted = ACCEPTED_FIELDS.get(name);
  if (accepted === undefined) return input;
  const filled: Record<string, unknown> = { ...(input as Record<string, unknown>) };
  if (accepted.has('range') && !('range' in filled)) filled['range'] = scope.range;
  if (accepted.has('channel') && !('channel' in filled)) filled['channel'] = scope.channel;
  const narrowsByText = typeof filled['query'] === 'string' && filled['query'].trim() !== '';
  const defaultsToAll = !('products' in filled) || (Array.isArray(filled['products']) && !filled['products'].length);
  if (accepted.has('products') && defaultsToAll && !narrowsByText && scope.products.length > 0) {
    filled['products'] = [...scope.products];
  }
  return filled;
}
