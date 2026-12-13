import { cloneState, encodeState } from './serialization';
import type { DemoState, DemoStateRepository, StateLoadResult } from './types';
import { createStoredState } from './stored-state';

/**
 * In-memory adapter. Used by tests and by server rendering, where browser
 * storage does not exist. Holds the encoded string rather than the object so it
 * exercises the same serialization path as the browser adapter.
 */
export function createMemoryStateRepository(
  seed: DemoState,
  initial?: DemoState,
): DemoStateRepository {
  let stored: string | null = initial ? encodeState(initial) : null;

  return createStoredState(seed, {
    read: () => stored,
    write: (value) => { stored = value; },
    clear: () => { stored = null; },
    exclusive: async (work) => work(),
  });
}

/**
 * Always-failing adapter. Used by the documented QA seam to exercise the save
 * error path, which a local storage backend would otherwise never reach.
 */
export function createFailingStateRepository(
  seed: DemoState,
  message = 'Demo storage is unavailable.',
): DemoStateRepository {
  return {
    async load(): Promise<StateLoadResult> {
      return { status: 'unavailable', state: cloneState(seed), error: null };
    },
    async update(): Promise<never> {
      throw new Error(message);
    },
    async save(): Promise<void> {
      throw new Error(message);
    },
    async reset(): Promise<never> {
      throw new Error(message);
    },
  };
}
