import { beforeEach, describe, expect, it } from 'vitest';
import { buildDemoSeedState } from '@/fixtures/demo-seed';
import { createBrowserStateRepository, stateKey } from '@/repositories/browser-state-repository';
import { createMemoryStateRepository } from '@/repositories/memory-state-repository';
import { runSeoAuditForAllPages } from '@/services/seo-audit-service';
import { runGeoAuditForAllPages } from '@/services/geo-audit-service';
import { runAuditForAllListings } from '@/services/amazon-service';
import { setContentStatus } from '@/services/content-service';
import { CONTENT_STATUSES } from '@/domain/types';
import { previewDemoReset, resetDemoData } from '@/services/demo-state-service';

const namespace = 'growthos.test.writes';
const key = stateKey(namespace);
const seed = buildDemoSeedState();
const browser = () => createBrowserStateRepository(seed, { namespace });

beforeEach(() => localStorage.removeItem(key));

describe('writes against the latest valid state', () => {
  it.each(['browser', 'memory'])('keeps all three simultaneous audits (%s)', async (adapter) => {
    const memory = createMemoryStateRepository(seed);
    const repository = adapter === 'browser' ? browser : () => memory;
    const results = await Promise.all([
      runSeoAuditForAllPages({ state: repository() }),
      runGeoAuditForAllPages({ state: repository() }),
      runAuditForAllListings({ state: repository() }),
    ]);
    expect(results.map((r) => r.status)).toEqual(['done', 'done', 'done']);
    const { state } = await repository().load();
    expect(state.auditResults).toHaveLength(seed.pageSnapshots.length * 2);
    expect(state.listingAudits).toHaveLength(seed.amazonListings.length);
  });

  it('preserves two edits to different rows of the same collection', async () => {
    const edits = seed.contentIdeas.slice(0, 2).map((idea) => ({
      id: idea.id, status: CONTENT_STATUSES.find((status) => status !== idea.status)!,
    }));
    expect(edits).toHaveLength(2);
    await Promise.all(edits.map(({ id, status }) => setContentStatus({ state: browser() }, id, status)));
    expect((await browser().load()).state.contentIdeas.slice(0, 2).map(({ id, status }) => ({ id, status }))).toEqual(edits);
  });

  it.each(['{invalid', JSON.stringify({ ...seed, schemaVersion: 6 })])(
    'leaves unreadable data intact until explicit reset (case %#)', async (raw) => {
      localStorage.setItem(key, raw);
      const state = browser();
      expect((await state.load()).status).toBe('corrupted');
      expect(await runSeoAuditForAllPages({ state })).toMatchObject({ status: 'error' });
      await expect(state.save(seed)).rejects.toThrow(/reset/i);
      expect(localStorage.getItem(key)).toBe(raw);
      await state.reset();
      expect((await runSeoAuditForAllPages({ state })).status).toBe('done');
    },
  );

  it('never overwrites an entry it could not read, even when setItem is available', async () => {
    let written = false;
    const state = createBrowserStateRepository(seed, { storage: {
      getItem() { throw new Error('read failed'); },
      setItem() { written = true; },
      removeItem() { throw new Error('unexpected reset'); },
    } });
    expect((await runGeoAuditForAllPages({ state })).status).toBe('error');
    expect(written).toBe(false);
  });

  it('rejects a reset confirmed against an outdated preview', async () => {
    const repo = browser();
    const result = await previewDemoReset(repo);
    if (result.status !== 'ready') throw new Error(result.message);
    await runAuditForAllListings({ state: browser() });
    expect((await resetDemoData(repo, result.preview)).status).toBe('error');
    expect((await repo.load()).state.listingAudits).toHaveLength(seed.amazonListings.length);
  });
});

it('detects a concurrent change from an uncoordinated writer before committing', async () => {
  const repo = browser();
  const other = JSON.stringify({ ...seed, contentIdeas: [] });
  await expect(repo.update(() => {
    localStorage.setItem(key, other);
    return { changes: { products: [] }, result: 'saved' };
  })).rejects.toThrow(/changed/i);
  expect(localStorage.getItem(key)).toBe(other);
});

it('an invalid update is rejected before it can damage a valid record', async () => {
  const repo = browser();
  await repo.save(seed);
  const before = localStorage.getItem(key);
  await expect(repo.update(() => ({
    changes: { products: [{ ...seed.products[0]!, priceCents: 1.5 }] }, result: 'saved',
  }))).rejects.toThrow(TypeError);
  expect(localStorage.getItem(key)).toBe(before);
});

it('reports a failed reset if storage is unavailable', async () => {
  const repo = createBrowserStateRepository(seed, { storage: null });
  expect((await resetDemoData(repo)).status).toBe('error');
});

it('does not silently undo a newer status change', async () => {
  const idea = seed.contentIdeas[0]!;
  const next = CONTENT_STATUSES.find((s) => s !== idea.status)!;
  const state = browser();
  expect((await setContentStatus({ state }, idea.id, next, idea.status)).status).toBe('saved');
  expect(await setContentStatus({ state }, idea.id, idea.status, idea.status))
    .toMatchObject({ status: 'error', message: expect.stringContaining('record changed') });
  expect((await state.load()).state.contentIdeas[0]?.status).toBe(next);
});
