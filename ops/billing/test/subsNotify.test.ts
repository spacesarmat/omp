import { describe, it, expect } from 'vitest';
import {
  SEND_MIN_MS,
  SEND_TRIES,
  claimNotices,
  finishNotice,
  planNotifies,
  recordFindings,
  releaseStaleClaims,
} from '../src/subsFindings.mjs';
import { runSubsNotices } from '../src/subsNotify.mjs';

const H = 'a'.repeat(40);
const H2 = 'b'.repeat(40);
const now = 1_800_000_000_000;

function seeded(over = {}) {
  let state = { accounts: [{ id: 'a1', telegramId: '55', lang: 'ru' }] };
  const report = (hash, title) => ({
    ok: true,
    notify: true,
    rows: [{ hash, title, subId: 's1', subQuery: 'тест', quality: 'WEB-DL', size: 0, seeders: -1, device: 'dev-1', at: now }],
  });
  state = recordFindings(state, 'a1', report(H, 'Раздача 1'), now);
  state = recordFindings(state, 'a1', report(H2, 'Раздача 2'), now + 1);
  return { state, ...over };
}

function fakeStore(initial) {
  let state = initial;
  return {
    read: async () => state,
    async update(fn) {
      const out = await fn(state);
      if (out && out.state) state = out.state;
      return out && 'result' in out ? out.result : out;
    },
    peek: () => state,
  };
}

describe('claimNotices', () => {
  it('moves a batch out of the queue and starts the pause', () => {
    const { state } = seeded();
    const r = claimNotices(state, now, () => true);
    expect(r.list.length).toBe(1);
    expect(r.list[0].rows.length).toBe(2);
    expect(r.list[0].text).toContain('Новое по подписке');
    expect(r.state.subsFindings.a1.rows).toEqual([]);
    expect(r.state.subsFindings.a1.lastSent).toBe(now);
    // the same tick cannot send it again
    expect(claimNotices(r.state, now + 1000, () => true).list).toEqual([]);
  });
  it('sends nothing to an inactive subscription or an unlinked person', () => {
    const { state } = seeded();
    expect(claimNotices(state, now, () => false).list).toEqual([]);
    const noTg = { ...state, accounts: [{ id: 'a1', lang: 'ru' }] };
    expect(claimNotices(noTg, now, () => true).list).toEqual([]);
  });
});

describe('finishNotice', () => {
  it('a delivered batch leaves no trace', () => {
    const { state } = seeded();
    const c = claimNotices(state, now, () => true);
    const done = finishNotice(c.state, c.list[0], true, now + 100);
    expect(done.subsFindings.a1.claims).toEqual([]);
    expect(done.subsFindings.a1.rows).toEqual([]);
    expect(planNotifies(done, now + SEND_MIN_MS * 2, () => true)).toEqual([]);
  });
  it('a refused batch comes back and may be retried', () => {
    const { state } = seeded();
    const c = claimNotices(state, now, () => true);
    const back = finishNotice(c.state, c.list[0], false, now + 100);
    expect(back.subsFindings.a1.rows.length).toBe(2);
    expect(back.subsFindings.a1.lastSent).toBe(0);
    expect(planNotifies(back, now + 200, () => true).length).toBe(1);
    // up to SEND_TRIES attempts, then it is dropped - the count survives between claims on its own
    let s = back;
    for (let i = 1; i < SEND_TRIES; i++) {
      const again = claimNotices(s, now + 1000 * i, () => true);
      expect(again.list[0].tries).toBe(i);
      s = finishNotice(again.state, again.list[0], false, now + 1000 * i);
    }
    expect(s.subsFindings.a1.rows.length).toBe(0);
  });
});

describe('releaseStaleClaims', () => {
  it('returns a claim left by a dead process', () => {
    const { state } = seeded();
    const c = claimNotices(state, now, () => true);
    const later = releaseStaleClaims(c.state, now + SEND_MIN_MS + 1000);
    expect(later.subsFindings.a1.claims).toEqual([]);
    expect(later.subsFindings.a1.rows.length).toBe(2);
    expect(later.subsFindings.a1.lastSent).toBe(0);
    // nothing stuck: the state object is not rebuilt
    expect(releaseStaleClaims(later, now + SEND_MIN_MS + 2000)).toBe(later);
  });
});

describe('runSubsNotices', () => {
  it('sends once and confirms', async () => {
    const { state } = seeded();
    const store = fakeStore(state);
    const seen = [];
    const out = await runSubsNotices({ store, now, send: async (chatId, text) => { seen.push([chatId, text]); return { ok: true }; } });
    expect(out).toEqual({ sent: 1, failed: 0 });
    expect(seen[0][0]).toBe('55');
    expect(seen[0][1]).toContain('Раздача 1');
    expect(store.peek().subsFindings.a1.rows).toEqual([]);
    expect(store.peek().subsFindings.a1.claims).toEqual([]);
  });
  it('an answer with ok:false is a failure, not a delivery', async () => {
    // sendCopied answers { ok: false, messageId: 0 } when Telegram refuses the message (limit, blocked
    // bot, deleted account); a truthy object must not read as sent
    const { state } = seeded();
    const store = fakeStore(state);
    const out = await runSubsNotices({ store, now, send: async () => ({ ok: false, messageId: 0 }) });
    expect(out).toEqual({ sent: 0, failed: 1 });
    expect(store.peek().subsFindings.a1.rows.length).toBe(2);
  });
  it('a failed send returns the batch and reports it', async () => {
    const { state } = seeded();
    const store = fakeStore(state);
    const out = await runSubsNotices({ store, now, send: async () => { throw new Error('telegram down'); } });
    expect(out).toEqual({ sent: 0, failed: 1 });
    expect(store.peek().subsFindings.a1.rows.length).toBe(2);
  });
  it('does not touch the queue of an inactive person', async () => {
    const { state } = seeded();
    const store = fakeStore(state);
    let calls = 0;
    const out = await runSubsNotices({ store, now, isActive: () => false, send: async () => { calls++; return { ok: true }; } });
    expect(out).toEqual({ sent: 0, failed: 0 });
    expect(calls).toBe(0);
    expect(store.peek().subsFindings.a1.rows.length).toBe(2);
  });
  it('refuses to run without a sender', async () => {
    const { state } = seeded();
    expect(await runSubsNotices({ store: fakeStore(state) })).toEqual({ sent: 0, failed: 0 });
  });
});
