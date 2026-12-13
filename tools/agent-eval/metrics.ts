import { passedFirstTime } from '@/services/agent/replays';
import type { AgentTurnResult } from '@/services/agent/turn-types';

export type Checks = {
  tools: boolean | null;
  scope: boolean;
  citations: boolean | null;
  outcome: boolean;
};

export interface Observation {
  id: string;
  model: string;
  calls: string[];
  scope: AgentTurnResult['scope'];
  status: AgentTurnResult['status'];
  validation: AgentTurnResult['validation'];
  tokens: number | null;
  elapsedMs: number | null;
  checks: Checks | null;
  errors: string[];
}

export function observe(id: string, result: AgentTurnResult, elapsedMs: number | null): Observation {
  return {
    id, model: result.model, status: result.status, validation: result.validation,
    calls: result.toolCalls.map(call => call.name + ':' + call.status), scope: result.scope,
    tokens: result.usage === null ? null : result.usage.promptTokens + result.usage.completionTokens,
    elapsedMs, checks: null, errors: [],
  };
}

export function summarize(rows: readonly Observation[]) {
  const measured = rows.filter(row => row.checks !== null);
  function count(select: (row: Observation) => boolean | null) {
    const eligible = rows.map(select).filter(value => value !== null);
    return { passed: eligible.filter(Boolean).length, total: eligible.length };
  }
  function average(select: (row: Observation) => number | null) {
    const values = rows.map(select).filter(value => value !== null);
    return { mean: values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : null, samples: values.length };
  }
  return {
    turns: rows.length,
    scenarios: { passed: measured.filter(row => row.errors.length === 0).length, total: measured.length },
    tools: count(row => row.checks?.tools ?? null),
    scope: count(row => row.checks?.scope ?? null),
    citations: count(row => row.checks?.citations ?? null),
    firstPass: count(passedFirstTime),
    // A rejected submission that never receives a second answer is an unsuccessful repair.
    repair: count(({ status, validation }) => {
      if (!validation[0]?.issueCodes.length) return null;
      return status === 'answered' && validation.length === 2 && validation[1]?.issueCodes.length === 0;
    }),
    fallback: count(row => row.status === 'fallback'),
    failed: count(row => row.status === 'failed'),
    tokens: average(row => row.tokens),
    latency: average(row => row.elapsedMs),
  };
}
