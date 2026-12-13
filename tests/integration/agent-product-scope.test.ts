// @vitest-environment node
import { expect, it } from 'vitest';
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
