import type { DemoStateRepository, StateUpdate } from '@/repositories/types';

/** Services return success only after the validated update has been persisted. */
export async function changeState<T>(
  repository: DemoStateRepository,
  fallback: string,
  change: StateUpdate<T>,
): Promise<T | { status: 'error'; message: string }> {
  try {
    return await repository.update(change);
  } catch (cause) {
    return { status: 'error', message: cause instanceof Error ? cause.message : fallback };
  }
}

/** Compare the row shown in the editor with the newly loaded, schema-normalized
 * row. Changes to other records never invalidate a draft. */
export function assertUnchanged<T>(original: T | undefined, current: T): void {
  if (original !== undefined && JSON.stringify(original) !== JSON.stringify(current)) {
    throw new Error('This record changed since you opened it. Copy your draft and reload before saving.');
  }
}
