import type { DemoState, DemoStateRepository, StateLoadResult, StateUpdate } from './types';
import { cloneState, decodeState, encodeState } from './serialization';

interface StateStorage {
  read(): string | null;
  write(value: string): void;
  clear(): void;
  exclusive<T>(work: () => T): Promise<T>;
}

const CONFLICT = 'Saved data changed. Reload the page and review your changes before trying again.';

/** Both adapters use the same validation, update and reset rules. */
export function createStoredState(seed: DemoState, storage: StateStorage): DemoStateRepository {
  function read(): StateLoadResult {
    const raw = storage.read();
    if (raw === null) return { status: 'empty', state: cloneState(seed), error: null, revision: null };
    return { ...decodeState(raw, cloneState(seed)), revision: raw };
  }

  function update<T>(change: StateUpdate<T>): Promise<T> {
    return storage.exclusive(() => {
      // Read failures propagate here. A fallback seed is for display only.
      const current = read();
      if (current.status === 'corrupted') {
        throw new Error('Stored data could not be read. Reset the demo on the About page before saving.');
      }
      const { result, changes } = change(current.state);
      if (changes !== undefined) {
        const encoded = encodeState({ ...current.state, ...changes });
        if (storage.read() !== current.revision) throw new Error(CONFLICT);
        storage.write(encoded);
      }
      return result;
    });
  }

  return {
    async load() {
      try {
        return read();
      } catch {
        return { status: 'unavailable', state: cloneState(seed), error: null };
      }
    },
    update,
    save: (state) => update(() => {
      // Full fixture replacements must independently satisfy the contract.
      encodeState(state);
      return { changes: state, result: undefined };
    }),
    reset: (expectedRevision) => storage.exclusive(() => {
      if (expectedRevision !== undefined && storage.read() !== expectedRevision) throw new Error(CONFLICT);
      storage.clear();
      return { status: 'empty', state: cloneState(seed), error: null, revision: null };
    }),
  };
}
