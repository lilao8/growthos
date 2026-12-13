import { fnv1a } from '@/domain/fingerprint';

// In WebKit the next lock owner can still see an older localStorage snapshot.
// Advertise a short-lived receipt in the lock manager (no second storage key).
// Successive writers inspect the newest receipt under the same exclusive lock.
const RECEIPT_MS = 2_000;

function revision(raw: string | null): string {
  return raw === null ? 'empty' : raw.length + '-' + fnv1a(raw);
}

async function awaitRevision(read: () => string | null, expected: string) {
  const deadline = Date.now() + RECEIPT_MS;
  while (revision(read()) !== expected) {
    if (Date.now() >= deadline) throw new Error('Saved data has not synchronized. Reload before saving again.');
    // Only a stale tab waits. Check the actual value after each yield.
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  }
}

function publish(locks: LockManager, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    void locks.request(name, async () => {
      resolve();
      await new Promise<void>((release) => setTimeout(release, RECEIPT_MS));
    }).catch(reject);
  });
}

export async function browserWriteLock<T>(key: string, read: () => string | null, work: () => T): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return work();
  return locks.request(key, async () => {
    const prefix = key + ':receipt:';
    const { held = [] } = await locks.query();
    // Ignore old receipts even if a background tab throttled its release timer.
    const now = Date.now();
    let sequence = now - RECEIPT_MS;
    let expected = '';
    for (const { name } of held) {
      if (!name?.startsWith(prefix)) continue;
      const [order, digest] = name.slice(prefix.length).split(':');
      if (Number(order) > sequence && digest) {
        sequence = Number(order);
        expected = digest;
      }
    }
    if (expected) await awaitRevision(read, expected);
    const before = read();
    const result = work();
    const after = read();
    if (before !== after) await publish(locks, prefix + Math.max(Date.now(), sequence + 1) + ':' + revision(after));
    return result;
  });
}
