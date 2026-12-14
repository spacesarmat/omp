// The background monitoring page is another JS context: it never calls installErrorHooks, so storage warnings
// have to work on their own. Fresh module instances here, because both the listener and the failed-key list
// live in module state.
import { describe, it, expect, beforeEach, vi } from 'vitest';

beforeEach(() => localStorage.clear());

async function fresh() {
  vi.resetModules();
  const storage = await import('../../src/store/storage');
  const log = await import('../../src/lib/log');
  return { storage, log };
}

describe('installStorageWarnings without the window hooks', () => {
  it('warns about a refused write when only the background page registered', async () => {
    const { storage, log } = await fresh();
    log.installStorageWarnings();
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === 'tsp.monitorFound') throw new Error('quota exceeded');
      return real.call(this, k, v);
    };
    try {
      expect(storage.saveJson('tsp.monitorFound', [{ subId: 's' }])).toBe(false);
    } finally {
      Storage.prototype.setItem = real;
    }
    const warned = log.logEntries().filter((e) => e.l === 'warn' && e.x.indexOf('Память приложения не приняла запись') === 0);
    expect(warned.length).toBe(1);
    expect(warned[0].x).toContain('tsp.monitorFound');
    // registering twice (the app and the page in one context) does not repeat the line
    log.installStorageWarnings();
    expect(log.logEntries().filter((e) => e.l === 'warn').length).toBe(1);
  });
});
