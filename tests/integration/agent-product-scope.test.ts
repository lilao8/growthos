// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { DEFAULT_SCOPE } from '@/domain/agent/scope';
import { runAgentTurn } from '@/services/agent/orchestrator';
import { createScriptedModel } from '@/services/agent/scripted-model';
import { buildDemoSeedState } from '@/fixtures/demo-seed';
import { createFixtureTrafficRepository } from '@/repositories/traffic-repository';
import { runTool } from '@/services/agent-tools/registry';

const data = {
  traffic: createFixtureTrafficRepository(),
  state: { source: 'seed' as const, value: buildDemoSeedState() },
  now: () => '2026-08-31T00:00:00Z',
};
const tent = 'prd_ridgeline_2p_tent';

it.each([tent, 'nt-tent-rdg2', 'Ridgeline 2P Backpacking Tent', ' Ｒidgeline  2p '])(
  'resolves %s to the same product across catalogue, audit and support tools', async (key) => {
    for (const name of ['get_product_performance', 'get_audit_findings', 'get_support_feedback']) {
      const result = await runTool(name, { products: [key] }, data);
      if (result.status !== 'ok') throw new Error(name + ': ' + result.status);
      const refs = [...result.meta.refs, ...result.meta.auditRefs];
      expect(new Set(refs.map((ref) => ref.productId))).toEqual(new Set([tent]));
    }
  },
);

it('never silently expands a non-unique audit query to every page', async () => {
  const result = await runTool('get_audit_findings', { products: ['Ridgeline'] }, data);
  if (result.status !== 'empty') throw new Error(result.status);
  expect(result.meta.auditRefs).toHaveLength(0);
  expect(result.meta.gaps[0]?.message).toMatch(/unique|ambiguous/i);
});

function turn(products: string[], calls: [string, unknown][], fail = false) {
  const model = createScriptedModel('scope-probe', (messages) => {
    if (!messages.some((m) => m.role === 'tool')) {
      return { type: 'tool_calls', calls: calls.map(([name, args], i) => ({ name, id: String(i), arguments: JSON.stringify(args) })) };
    }
    if (fail) throw new Error('offline');
    return { type: 'final', content: JSON.stringify({ summary: 'Check the available evidence.', facts: [], findings: [], gaps: [] }) };
  });
  return runAgentTurn({ question: 'Follow up', history: [], scope: { ...DEFAULT_SCOPE, products } }, { model, ...data });
}

it('canonicalizes scope changes and deduplicates aliases before the next call', async () => {
  const result = await turn([], [
    ['set_analysis_scope', { products: ['Ridgeline 2P', 'nt-tent-rdg2'], range: 7 }],
    ['get_support_feedback', {}],
  ]);
  expect(result.scope).toEqual({ range: 7, channel: null, products: [tent] });
  expect(result.toolCalls[1]?.input).toMatchObject({ products: [tent], range: 7 });
  expect(result.toolCalls[1]?.status).toBe('ok');
});

it('resolves a legacy name and limits audit evidence to that SKU', async () => {
  const result = await turn(['Ridgeline 2P'], [['get_audit_findings', {}]], true);
  expect(result.scope.products).toEqual([tent]);
  expect(result.toolCalls[0]?.input).toMatchObject({ products: [tent] });
  expect(new Set(result.citations.audits.map((ref) => ref.productId))).toEqual(new Set([tent]));
});

it.each(['get_funnel', 'get_channel_performance'])('blocks %s for a product before any traffic read, even on fallback', async (name) => {
  const reads = vi.spyOn(data.traffic, 'load');
  for (const args of [{}, null, { products: [] }, { products: [tent] }]) {
    for (const fail of [true, false]) {
      const result = await turn([tent], [[name, args]], fail);
      expect(result.status).toBe(fail ? 'fallback' : 'answered');
      expect(result.toolCalls[0]?.status).toBe('unsupported');
      expect(result.toolGaps[0]?.message).toMatch(/product/i);
      expect(result.citations.refs).toHaveLength(0);
      expect(result.answer?.findings).toHaveLength(0);
    }
  }
  expect(reads).not.toHaveBeenCalled();
  reads.mockRestore();
});

it('does not reuse site evidence gathered before a product narrowing in the same batch', async () => {
  const result = await turn([], [['get_funnel', {}], ['set_analysis_scope', { products: [tent] }], ['get_funnel', {}]], true);
  expect(result.toolCalls.map((c) => c.status)).toEqual(['ok', 'ok', 'unsupported']);
  expect(result.answer?.findings).toHaveLength(0);
  expect(result.citations.refs).toHaveLength(0);
});

it('rejects a mixed or ambiguous selection atomically and does not run dependent queries against the old scope', async () => {
  const result = await turn([], [
    ['set_analysis_scope', { range: 7, products: [tent, 'Ridgeline'] }],
    ['get_audit_findings', {}],
  ], true);
  expect(result.scope).toEqual(DEFAULT_SCOPE);
  expect(result.toolCalls.map((c) => c.status)).toEqual(['invalid-input', 'unsupported']);
  expect(result.toolGaps[0]?.message).toMatch(/unique|ambiguous/i);
  expect(result.citations.audits).toHaveLength(0);
});

it('allows an explicit one-off SKU lookup and a subsequent explicit scope reset', async () => {
  const lookup = await turn([tent], [['get_product_performance', { products: ['NT-TENT-RDG3'] }]], true);
  expect(lookup.scope.products).toEqual([tent]);
  expect(new Set(lookup.citations.refs.map((r) => r.productId))).toEqual(new Set(['prd_ridgeline_3p_tent']));
  const result = await turn([tent], [['set_analysis_scope', { products: [] }], ['get_funnel', {}]], true);
  expect(result.scope.products).toEqual([]);
  expect(result.toolCalls[1]?.status).toBe('ok');
  expect(result.answer?.findings.length).toBeGreaterThan(0);
});

it('allows correction of a rejected selection before running the dependent lookup', async () => {
  const result = await turn([], [
    ['set_analysis_scope', { products: ['Ridgeline'] }],
    ['set_analysis_scope', { products: ['Ridgeline 2P'] }],
    ['get_support_feedback', {}],
  ]);
  expect(result.toolCalls.map((c) => c.status)).toEqual(['invalid-input', 'ok', 'ok']);
  expect(result.toolGaps).toEqual([]);
  expect(result.citations.refs[0]?.productId).toBe(tent);
});

it('handles an unresolved legacy product without returning a site report', async () => {
  const result = await turn(['Ridgeline'], [['get_funnel', {}]], true);
  expect(result.toolCalls[0]?.status).toBe('unsupported');
  expect(result.toolGaps[0]?.message).toMatch(/unique/i);
  expect(result.citations.refs).toEqual([]);
});
