import type { DemoState, DemoStateRepository } from './types';
import { createStoredState } from './stored-state';

/**
 * Browser storage adapter.
 *
 * Isolation rules:
 * - Every key is namespaced. `reset()` removes only keys under this project's
 *   namespace, so it can never clear unrelated data in the same origin.
 * - E2E runs override the namespace via NEXT_PUBLIC_GROWTHOS_STORAGE_NAMESPACE.
 * - On the server there is no localStorage; reads report 'unavailable' and the
 *   caller renders seed data rather than an empty screen.
 */

const DEFAULT_STORAGE_NAMESPACE = 'growthos.demo';

function resolveNamespace(): string {
  const configured = process.env.NEXT_PUBLIC_GROWTHOS_STORAGE_NAMESPACE;
  return configured && configured.length > 0
    ? configured
    : DEFAULT_STORAGE_NAMESPACE;
}

export function stateKey(namespace: string): string {
  return `${namespace}.state`;
}

/** The slice of the Storage API this adapter needs. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getBrowserStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    // Storage can throw when blocked by browser privacy settings.
    return null;
  }
}

export interface BrowserStateRepositoryOptions {
  namespace?: string;
  /** Injectable for tests; defaults to the real localStorage when present. */
  storage?: StorageLike | null;
}

export function createBrowserStateRepository(
  seed: DemoState,
  options: BrowserStateRepositoryOptions = {},
): DemoStateRepository {
  const namespace = options.namespace ?? resolveNamespace();
  const key = stateKey(namespace);
  function storage(): StorageLike {
    const value = options.storage === undefined ? getBrowserStorage() : options.storage;
    if (value === null) throw new Error('Browser storage is unavailable.');
    return value;
  }

  return createStoredState(seed, {
    read: () => storage().getItem(key),
    write: (value) => storage().setItem(key, value),
    clear: () => storage().removeItem(key),
    async exclusive<T>(work: () => T): Promise<T> {
      // One lock per namespace across tabs. Without Web Locks, the entire
      // read/modify/write still runs synchronously in this JavaScript realm.
      const locks = globalThis.navigator?.locks;
      return locks ? locks.request(key, work) : work();
    },
  });
}
