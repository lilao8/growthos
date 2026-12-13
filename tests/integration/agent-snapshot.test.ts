// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/agent/route';
import { DEFAULT_SCOPE } from '@/domain/agent/scope';
import { buildDemoSeedState } from '@/fixtures/demo-seed';
import { createMemoryStateRepository } from '@/repositories/memory-state-repository';
import { runSeoAuditForAllPages } from '@/services/seo-audit-service';
import { runGeoAuditForAllPages } from '@/services/geo-audit-service';
import { runAuditForAllListings } from '@/services/amazon-service';
import { askAgent } from '@/services/agent/client';
import { MAX_LOCAL_STATE_BYTES, parseLocalState } from '@/services/agent-tools/local-state';
import { MAX_REQUEST_BYTES } from '@/services/agent/request';

afterEach(() => vi.unstubAllEnvs());

it('answers through the real route after all three audits, sending only the catalogue snapshot', async () => {
  vi.stubEnv('AGENT_LIVE_ENABLED', 'true');
  vi.stubEnv('AGENT_MODEL_PROVIDER', 'scripted');
  const deps = { state: createMemoryStateRepository(buildDemoSeedState()) };
  for (const audit of [runSeoAuditForAllPages, runGeoAuditForAllPages, runAuditForAllListings]) {
    expect((await audit(deps)).status).toBe('done');
  }
  const { state } = await deps.state.load();
  expect(Buffer.byteLength(JSON.stringify(state))).toBeGreaterThan(MAX_LOCAL_STATE_BYTES);
  let sent = '';
  const outcome = await askAgent({
    question: '过去 30 天，独立站最该优先排查什么？', history: [], scope: DEFAULT_SCOPE, state,
  }, () => {}, { fetcher: async (_, init) => {
    sent = String(init?.body);
    return POST(new Request('http://localhost/api/agent', init));
  } });
  const request = JSON.parse(sent) as { state: unknown };
  expect(Buffer.byteLength(JSON.stringify(request.state))).toBeLessThanOrEqual(MAX_LOCAL_STATE_BYTES);
  expect(Buffer.byteLength(sent)).toBeLessThanOrEqual(MAX_REQUEST_BYTES);
  const { products, pageSnapshots, auditResults, schemaVersion } = state;
  expect(request.state).toEqual({ products, pageSnapshots, auditResults, schemaVersion });
  expect(outcome).toMatchObject({ kind: 'done', result: { status: 'answered' } });
});

it('validates the narrow snapshot and rejects malformed, partial or unknown data', () => {
  const { products, pageSnapshots, schemaVersion, auditResults } = buildDemoSeedState();
  const valid = { products, pageSnapshots, schemaVersion, auditResults };
  expect(parseLocalState(valid, 100).ok).toBe(true);
  for (const value of [
    { ...valid, schemaVersion: 0 }, { ...valid, products: [null] }, { ...valid, pageSnapshots: undefined },
    { ...valid, auditResults: [{}] }, { ...valid, unrelated: true }, { ...valid, contentIdeas: [] },
  ]) expect(parseLocalState(value, 100).ok).toBe(false);
});

it('drops only the oldest complete history turns when UTF-8 makes the request too large', async () => {
  const deps = { state: createMemoryStateRepository(buildDemoSeedState()) };
  await runSeoAuditForAllPages(deps);
  await runGeoAuditForAllPages(deps);
  const { state } = await deps.state.load();
  const history = Array.from({ length: 10 }, (_, i) => ({
    question: String(i) + '问'.repeat(499), answerSummary: '答'.repeat(4000),
  }));
  const input = { state, question: '再看一下', scope: DEFAULT_SCOPE, history };
  let sent = '';
  await askAgent(input, () => {}, { fetcher: async (_, init) => {
    sent = String(init?.body);
    return Response.json({ message: 'captured' }, { status: 400 });
  } });
  expect(Buffer.byteLength(sent)).toBeLessThanOrEqual(MAX_REQUEST_BYTES);
  const payload = JSON.parse(sent) as { history: typeof history };
  expect(payload.history.length).toBeGreaterThan(0);
  expect(payload.history.length).toBeLessThan(10);
  expect(payload.history).toEqual(history.slice(-payload.history.length));
  expect(payload).toMatchObject({ scope: input.scope, question: input.question });
  expect(history).toHaveLength(10);
});

it('projects legacy requests only after validating all legacy fields', () => {
  const full = buildDemoSeedState();
  const parsed = parseLocalState(full, Buffer.byteLength(JSON.stringify(full)));
  if (!parsed.ok) throw new Error(parsed.error);
  expect(Object.keys(parsed.state).sort()).toEqual(['auditResults', 'pageSnapshots', 'products', 'schemaVersion']);
  expect(parseLocalState({ ...full, listingAudits: [false] }, 50000).ok).toBe(false);
});
