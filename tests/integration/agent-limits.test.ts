// @vitest-environment node
import { getEventListeners } from 'node:events';
import { expect, it, vi } from 'vitest';
import { createInputBudget } from '@/services/agent/budget/input-budget';
import { withTimeout } from '@/services/agent/execution/deadline';
import type { AgentMessage } from '@/services/agent/model';
import { DEFAULT_LIMITS } from '@/services/agent/orchestrator';
import { BUDGET_NUDGE } from '@/services/agent/prompt';

const limits = { ...DEFAULT_LIMITS, maxInputChars: 10_000 };
const prompt = (chars: number): AgentMessage[] => [{ role: 'user', content: 'x'.repeat(chars) }];

it('reserves an answer and remaining tool replies before splitting the batch', () => {
  const notes: string[] = [];
  const budget = createInputBudget(limits, notes);
  // 10,000 minus 1,000 reserved, 5,800 already sent and 200 for a later reply.
  expect(budget.allowance(prompt(5800), 2)).toBe(1500);
  expect(budget.allowance(prompt(5801), 2)).toBeNull();
  expect(budget.allowance(prompt(5801), 1)).toBeNull();
  const messages = prompt(5801);
  expect(budget.prepareRequest(messages)).toBe(true);
  expect(budget.prepareRequest(messages)).toBe(true);
  expect(messages.slice(1)).toEqual([{ role: 'user', content: BUDGET_NUDGE }]);
  expect(notes).toHaveLength(1);
});

it('keeps the exact soft and hard boundaries inclusive', () => {
  const budget = createInputBudget(limits, []);
  const messages = prompt(9000);
  expect(budget.prepareRequest(messages)).toBe(true);
  expect(messages).toHaveLength(1);
  expect(budget.prepareRequest(prompt(12500))).toBe(true);
  expect(budget.prepareRequest(prompt(12501))).toBe(false);
});

it('detaches a timed-out tool even when its read never settles and the turn is still active', async () => {
  vi.useFakeTimers();
  try {
    const { signal } = new AbortController();
    const read = new Promise<never>(() => {});
    const pending = expect(withTimeout(read, 5, signal)).rejects.toThrow('timed out after 5 ms');
    expect(getEventListeners(signal, 'abort')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5);
    await pending;
    expect(signal.aborted).toBe(false);
    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
