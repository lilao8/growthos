import { DEFAULT_SCOPE, type ConversationScope } from '@/domain/agent/scope';
import { buildDemoSeedState } from '@/fixtures/demo-seed';
import { createEmptyTrafficRepository, createFixtureTrafficRepository } from '@/repositories/traffic-repository';
import { runAgentTurn, type PriorTurn } from '@/services/agent/orchestrator';
import { listReplays } from '@/services/agent/replays';
import { createDemoModel, createScriptedModel } from '@/services/agent/scripted-model';
import { judge } from './judge';
import { observe, type Observation } from './metrics';
import { conversations, faultCases, type Scenario } from './scenarios';

export function fixtureData(empty = false) {
  return {
    state: { source: 'seed' as const, value: buildDemoSeedState() },
    traffic: empty ? createEmptyTrafficRepository() : createFixtureTrafficRepository(),
    now: () => '2026-09-01T00:00:00.000Z',
  };
}

function modelFor(fault: Scenario['fault']) {
  if (!fault || fault === 'empty') return createDemoModel();
  let calls = 0;
  return createScriptedModel(fault, () => {
    ++calls;
    if (fault === 'offline' || (fault === 'offline-after' && calls > 1)) throw new Error('Simulated outage');
    if (calls === 1) return { type: 'tool_calls', calls: [{ id: 'tickets', name: 'get_support_feedback', arguments: '{}' }] };
    if (fault === 'repair' && calls === 3) return {
      type: 'final', content: JSON.stringify({ summary: 'Review the ticket counts.', findings: [], facts: [], gaps: [] }),
    };
    return { type: 'final', content: fault === 'invalid'
      ? JSON.stringify({ summary: 'There were 999 tickets.', facts: [], findings: [], gaps: [] }) : '{' };
  });
}

async function runCases(groups: Scenario[][]) {
  const rows: Observation[] = [];
  for (const group of groups) {
    let scope: ConversationScope = DEFAULT_SCOPE;
    const history: PriorTurn[] = [];
    for (const scenario of group) {
      const deps = { ...fixtureData(scenario.fault === 'empty'), model: modelFor(scenario.fault) };
      const start = performance.now();
      const result = await runAgentTurn({ question: scenario.question, history, scope }, deps);
      const elapsed = performance.now() - start;
      rows.push(await judge(scenario, result, fixtureData(scenario.fault === 'empty'), elapsed));
      history.push({
        question: scenario.question, answerSummary: result.answer?.summary.map(s => s.text).join('') ?? result.message ?? '',
      });
      scope = result.scope;
    }
  }
  return rows;
}

export async function evaluate() {
  const { replays, invalid } = listReplays();
  const groups: Record<string, Observation[]> = {
    current: await runCases(conversations),
    faults: await runCases(faultCases.map(scenario => [scenario])),
  };
  const errors = invalid.map(file => 'invalid-replay:' + file.index);
  for (const replay of replays) {
    const group = 'recorded/' + replay.source + '/' + replay.model;
    const rows = groups[group] ??= [];
    for (const [i, { result }] of replay.turns.entries()) {
      if (result.model !== replay.model) errors.push('model-mismatch:' + replay.id);
      rows.push(observe(replay.id + '/' + (i + 1), result, null));
    }
  }
  for (const source of ['live-model', 'scripted']) {
    if (!replays.some(replay => replay.source === source)) errors.push('missing-source:' + source);
  }
  for (const [key, rows] of Object.entries(groups)) {
    if (!rows.length || new Set(rows.map(row => row.id)).size !== rows.length) errors.push('invalid-group:' + key);
  }
  return { groups, errors };
}
