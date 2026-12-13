import { afterEach, expect, it, vi } from 'vitest';
import { browserWriteLock } from '@/repositories/browser-write-lock';

// Model the interval between transfer of a Web Lock and delivery of the
// preceding localStorage change. No wall-clock delays or real tabs needed.
function simulateTabs() {
  vi.useFakeTimers();
  const held = new Set<string>();
  vi.stubGlobal('navigator', { locks: {
    query: async () => ({ held: [...held].map((name) => ({ name })) }),
    async request(name: string, run: () => Promise<void>) {
      held.add(name);
      try { return await run(); } finally { held.delete(name); }
    },
  } });
  return held;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('waits for the newest write even when two versions have the same length', async () => {
  const held = simulateTabs();
  let first = '';
  const write = (text: string) => browserWriteLock('demo', () => first, () => { first = text; });
  await write('old');
  await write('new');
  expect(held.size).toBe(2);
  let second = 'old';
  const update = vi.fn(() => second);
  const result = browserWriteLock('demo', () => second, update);
  await vi.advanceTimersByTimeAsync(50);
  expect(update).not.toHaveBeenCalled();
  second = first;
  await vi.advanceTimersByTimeAsync(50);
  expect(await result).toBe('new');
  expect(update).toHaveBeenCalledOnce();
});

it('fails closed when a reset has not propagated and isolates other namespaces', async () => {
  simulateTabs();
  let first: string | null = 'old';
  await browserWriteLock('demo', () => first, () => { first = null; });
  expect(await browserWriteLock('other', () => 'old', () => 'saved')).toBe('saved');
  const update = vi.fn();
  const pending = expect(browserWriteLock('demo', () => 'old', update)).rejects.toThrow(/synchronized/);
  await vi.advanceTimersByTimeAsync(2100);
  await pending;
  expect(update).not.toHaveBeenCalled();
});
