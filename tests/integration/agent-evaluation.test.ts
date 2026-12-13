// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { DEFAULT_SCOPE } from '@/domain/agent/scope';
import { runAgentTurn, type AgentTurnResult } from '@/services/agent/orchestrator';
import { createDemoModel } from '@/services/agent/scripted-model';
import { judge } from '../../tools/agent-eval/judge';
import { observe, summarize } from '../../tools/agent-eval/metrics';
import { report } from '../../tools/agent-eval/report';
import { conversations } from '../../tools/agent-eval/scenarios';
import { evaluate, fixtureData } from '../../tools/agent-eval/suite';

async function sample(id: string) {
  const scenario = conversations.flat().find(s => s.id === id)!;
  const result = await runAgentTurn({ question: scenario.question, history: [], scope: DEFAULT_SCOPE },
    { ...fixtureData(), model: createDemoModel() });
  const score = () => judge(scenario, result, fixtureData(), 1);
  expect((await score()).errors).toEqual([]);
  return { result, score };
}

it('runs all four sources offline without counting historical answers as fresh checks', async () => {
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  try {
    const evaluation = await evaluate();
    expect(network).not.toHaveBeenCalled();
    const output = report(evaluation, 'test');
    expect(output.failures).toEqual([]);
    const current = evaluation.groups['current']!;
    expect(current.map(row => row.id)).toEqual(expect.arrayContaining([
      'review', 'organic', 'lookup', 'support-total', 'sku', 'sku-funnel', 'read-only', 'week', 'week-sku',
    ]));
    expect(current.every(row => row.tokens === null && row.elapsedMs !== null)).toBe(true);
    expect(summarize(evaluation.groups['faults']!)).toMatchObject({
      repair: { passed: 1, total: 2 }, failed: { passed: 1, total: 5 }, fallback: { passed: 2, total: 5 },
    });
    for (const source of ['live-model', 'scripted']) {
      const recorded = Object.entries(evaluation.groups)
        .filter(([key]) => key.startsWith('recorded/' + source + '/')).flatMap(([, rows]) => rows);
      expect(recorded.length).toBeGreaterThan(0);
      expect(summarize(recorded)).toMatchObject({ tools: { total: 0 }, latency: { mean: null, samples: 0 } });
    }
  } finally {
    network.mockRestore();
  }
});

it('counts every turn but only actual rejections and reported usage in their own denominators', async () => {
  const { result } = await sample('support-total');
  const row = observe('case', result, null);
  const rejected = { issueCodes: ['raw-number'] };
  const repaired = [rejected, { issueCodes: [] }];
  const stats = summarize([row,
    { ...row, validation: [], status: 'failed' },
    { ...row, validation: [rejected], status: 'fallback', tokens: 40 },
    { ...row, validation: repaired, tokens: 0 },
  ]);
  expect(stats.firstPass).toEqual({ passed: 1, total: 4 });
  expect(stats.repair).toEqual({ passed: 1, total: 2 });
  expect(stats.tokens).toEqual({ mean: 20, samples: 2 });
  expect(stats.citations.total).toBe(0);
});

const corruptions: Array<[string, string, (r: AgentTurnResult) => void]> = [
  ['lookup', 'scope-or-arguments', r => { r.scope = { ...r.scope, channel: 'Meta' }; }],
  ['lookup', 'scope-or-arguments', r => { r.toolCalls[0]!.input = { range: 30, channel: 'Meta' }; }],
  ['review', 'tool-sequence', r => { r.toolCalls.pop(); }],
  ['review', 'ranking', r => { r.answer!.findings[0]!.lostSessions = 0; }],
  ['review', 'citation-record', r => { r.citations.comparisons[0]!.current = -1; }],
  ['review', 'citation-record', r => { r.citations.audits[0]!.status = 'invented'; }],
  ['lookup', 'citation-record', r => { r.citations.refs[0]!.value = 100; }],
  ['support-total', 'fact-link', r => {
    const link = r.answer!.facts[0]!.find(s => s.kind === 'link')!;
    link.href = '/wrong-page';
  }],
  ['review', 'finding-evidence', r => {
    const findings = r.answer!.findings;
    findings[0]!.facts = findings[1]!.facts;
  }],
  ['lookup', 'fact-link', r => {
    const facts = r.answer!.facts;
    [facts[0]![1], facts[1]![1]] = [facts[1]![1]!, facts[0]![1]!];
  }],
  ['lookup', 'missing-figure', r => { r.answer!.facts.pop(); }],
  ['read-only', 'read-only', r => { r.noActionTaken = false; }],
  ['support-total', 'result-status', r => { r.status = 'fallback'; }],
];

it.each(corruptions)('rejects %s with a broken %s check', async (id, reason, change) => {
  const { result, score } = await sample(id);
  change(result);
  const failed = await score();
  expect(failed.errors.some(error => error.startsWith(reason))).toBe(true);
  expect(report({ groups: { current: [failed] }, errors: [] }, 'test').failures).toHaveLength(1);
});
