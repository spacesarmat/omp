import { describe, it, expect, vi } from 'vitest';
import { emptyState } from '../src/state.mjs';

const seen: unknown[] = [];

vi.mock('../src/subsNotify.mjs', () => ({
  runSubsNotices: vi.fn(async (deps: unknown) => {
    seen.push(deps);
    return { sent: 0, failed: 0 };
  }),
}));

import { runReminders } from '../src/server.mjs';
import { runSubsNotices } from '../src/subsNotify.mjs';

/** A store good enough for a tick without a database: no due reminders, no referral notices. */
function storeWith(state: unknown) {
  let cur = state as { settings: Record<string, unknown> };
  return {
    engine: 'memory',
    async read() {
      return cur;
    },
    async update(fn: (s: unknown) => { state?: unknown; result?: unknown }) {
      const out = await fn(cur);
      if (out && typeof out === 'object' && 'state' in out && out.state) cur = out.state as typeof cur;
      return out && typeof out === 'object' && 'result' in out ? out.result : out;
    },
    registry: {
      async tokenSecret() {
        return 'k'.repeat(40);
      },
      async touchRow() {},
      async activeRowsByCode() {
        return new Map();
      },
      async listDevices() {
        return [];
      },
      async activeRowForCode() {
        return null;
      },
    },
    async info() {
      return { engine: 'memory' };
    },
    async close() {},
    peek: () => cur,
  };
}

const net = async () => ({ ok: true, status: 200, text: async () => 'ok', json: async () => ({ ok: true }) });
const at = 1_800_000_000_000;

describe('the reminders tick also sends subscription finds', () => {
  it('calls the notifier with a sender and a paid-state check', async () => {
    const state = emptyState();
    state.settings.botToken = 't'.repeat(46);
    state.accounts = [{ id: 'a1', telegramId: '55', lang: 'ru' }];
    const out = await runReminders(storeWith(state), net, at);
    expect(out).toEqual({ sent: 0, failed: 0 });
    expect(vi.mocked(runSubsNotices)).toHaveBeenCalledTimes(1);

    const deps = seen[0] as { now: number; send: unknown; isActive: (id: string) => boolean };
    expect(deps.now).toBe(at);
    expect(typeof deps.send).toBe('function');
    // no subscription at all - the person stays silent
    expect(deps.isActive('a1')).toBe(false);
    expect(deps.isActive('nobody')).toBe(false);
  });

  it('treats a paid subscription as active and an expired one as not', async () => {
    const state = emptyState();
    state.settings.botToken = 't'.repeat(46);
    state.accounts = [{ id: 'a1', telegramId: '55', lang: 'ru' }];
    state.subscriptions = [
      { id: 'sub1', accountId: 'a1', product: 'jackett', paidUntil: at + 86400000 },
      { id: 'sub2', accountId: 'a2', product: 'jackett', paidUntil: at - 86400000 },
    ];
    seen.length = 0;
    await runReminders(storeWith(state), net, at);
    const deps = seen[0] as { isActive: (id: string) => boolean };
    expect(deps.isActive('a1')).toBe(true);
    expect(deps.isActive('a2')).toBe(false);
  });

  it('does not call the notifier when the bot token is absent', async () => {
    seen.length = 0;
    vi.mocked(runSubsNotices).mockClear();
    await runReminders(storeWith(emptyState()), net, at);
    expect(seen.length).toBe(0);
  });
});
