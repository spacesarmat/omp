import { describe, it, expect } from 'vitest';
import {
  BATCH_MAX,
  FINDINGS_CAP,
  SEND_MIN_MS,
  STALE_MS,
  countNew,
  claimNotices,
  dropStale,
  finishNotice,
  formatNotice,
  markSent,
  parseReport,
  planNotifies,
  recordFindings,
  releaseStaleClaims,
} from '../src/subsFindings.mjs';

const H = 'a'.repeat(40);
const H2 = 'b'.repeat(40);
const now = 1_800_000_000_000;
const report = (over = {}) => ({
  deviceId: 'dev-1',
  subscriptionId: 's1',
  notifyTelegram: true,
  query: 'тест',
  items: [{ infohash: H, title: 'Раздача  1080p', quality: 'WEB-DL', size: 5_000_000_000, seeders: 12, at: now }],
  ...over,
});

describe('parseReport', () => {
  it('accepts a real find and trims junk around it', () => {
    const r = parseReport(report());
    expect(r.ok).toBe(true);
    expect(r.notify).toBe(true);
    expect(r.rows[0]).toMatchObject({ hash: H, title: 'Раздача 1080p', subId: 's1', quality: 'WEB-DL', device: 'dev-1' });
    expect(r.rows[0].size).toBe(5_000_000_000);
  });
  it('rejects what cannot be trusted', () => {
    expect(parseReport(null).error).toBe('bad_body');
    expect(parseReport({ items: [] }).error).toBe('bad_subscription');
    expect(parseReport({ subscriptionId: 's1' }).error).toBe('bad_items');
    expect(parseReport(report({ items: [{ infohash: 'nope', title: 'X' }] })).error).toBe('no_items');
    expect(parseReport(report({ items: [{ infohash: H, title: '   ' }] })).error).toBe('no_items');
    expect(parseReport(report({ items: [{ infohash: H.toUpperCase(), title: 'ok' }] })).rows[0].hash).toBe(H);
  });
  it('drops control characters and caps sizes', () => {
    const r = parseReport(report({ items: [{ infohash: H, title: 'а\r\nб', size: -1, seeders: 1.7, at: 0 }] }));
    expect(r.rows[0].title).toBe('а б');
    expect(r.rows[0].size).toBe(0);
    expect(r.rows[0].seeders).toBe(1);
    expect(r.rows[0].at).toBe(0);
    const many = parseReport(report({ items: Array.from({ length: FINDINGS_CAP + 20 }, (_, i) => ({ infohash: i.toString(16).padStart(40, '0'), title: 't' + i })) }));
    expect(many.rows.length).toBeLessThanOrEqual(FINDINGS_CAP);
  });
});

describe('recordFindings', () => {
  it('stores a find once per subscription and infohash', () => {
    let s = recordFindings({}, 'acc', parseReport(report()), now);
    expect(s.subsFindings.acc.rows.length).toBe(1);
    s = recordFindings(s, 'acc', parseReport(report()), now + 1000);
    expect(s.subsFindings.acc.rows.length).toBe(1);
    const second = parseReport(report({ items: [{ infohash: H2, title: 'Вторая' }] }));
    expect(countNew(s, 'acc', second)).toBe(1);
    s = recordFindings(s, 'acc', second, now + 2000);
    expect(s.subsFindings.acc.rows.length).toBe(2);
  });
  it('keeps the newest rows when the queue overflows', () => {
    let s = {};
    for (let i = 0; i < FINDINGS_CAP + 10; i++) {
      s = recordFindings(s, 'acc', parseReport(report({ items: [{ infohash: i.toString(16).padStart(40, '0'), title: 't' + i }] })), now + i);
    }
    const rows = s.subsFindings.acc.rows;
    expect(rows.length).toBe(FINDINGS_CAP);
    expect(rows[0].title).toBe('t10');
    expect(rows[rows.length - 1].title).toBe('t' + (FINDINGS_CAP + 9));
  });
  it('a cancellation cannot evict other subscriptions from a full queue', () => {
    let s = {};
    for (let i = 0; i < FINDINGS_CAP; i++) {
      s = recordFindings(s, 'acc', parseReport(report({ subscriptionId: 'other', items: [{ infohash: i.toString(16).padStart(40, '0'), title: 't' + i }] })), now + i);
    }
    expect(s.subsFindings.acc.rows.length).toBe(FINDINGS_CAP);
    // a cancelled subscription that (wrongly or maliciously) still carries items must add nothing
    s = recordFindings(s, 'acc', {
      ok: true,
      notify: false,
      subIds: ['s1'],
      rows: Array.from({ length: 10 }, (_, i) => ({ hash: i.toString(16).padStart(40, 'f'), title: 'x' + i, subId: 's1', at: now })),
    }, now + 100);
    expect(s.subsFindings.acc.rows.length).toBe(FINDINGS_CAP);
    expect(s.subsFindings.acc.rows.every((r: { subId: string }) => r.subId === 'other')).toBe(true);
  });
  it('a cancelled subscription never gets its findings back', () => {
    const rows = [
      { subId: 's1', hash: H, title: 'Первая', at: now },
      { subId: 's2', hash: H2, title: 'Вторая', at: now },
    ];
    const c = claimNotices(state({ rows, lastSent: 0 }), now, () => true);
    expect(c.list.length).toBe(2);
    // the person turns s1 off while its letter is still in flight
    const cancelled = recordFindings(c.state, 'acc', { ok: true, notify: false, subIds: ['s1'], rows: [] }, now + 1);
    expect(cancelled.subsFindings.acc.claims.length).toBe(1);
    expect(cancelled.subsFindings.acc.claims[0].rows.map((r: { subId: string }) => r.subId)).toEqual(['s2']);
    // the in-flight letter fails: its rows must not return to the queue of a cancelled subscription
    const stuck = { ...cancelled.subsFindings.acc, claims: [{ accountId: 'acc', chatId: '55', lang: 'ru', rows: [{ subId: 's1', hash: H, title: 'Первая', at: now }], batch: 'b1', tries: 0, at: now - 60 * 60 * 1000 }] };
    const after = releaseStaleClaims({ accounts: [account()], subsFindings: { acc: stuck } }, now + 2 * 60 * 60 * 1000);
    expect(after.subsFindings.acc.rows.find((r: { subId: string }) => r.subId === 's1') === undefined).toBe(true);
  });
  it('a report with the switch off cancels that subscription only', () => {
    let s = recordFindings({}, 'acc', parseReport(report()), now);
    s = recordFindings(s, 'acc', parseReport(report({ subscriptionId: 's2', items: [{ infohash: H2, title: 'Другая' }] })), now + 1);
    expect(s.subsFindings.acc.rows.length).toBe(2);
    // the phone reports the switch off (or the deletion) without items
    const cancel = { ok: true, rows: [], notify: false, subIds: ['s1'] };
    s = recordFindings(s, 'acc', cancel, now + 2);
    expect(s.subsFindings.acc.rows.map((r) => r.subId)).toEqual(['s2']);
  });
});

const account = (over = {}) => ({ id: 'acc', telegramId: '55', lang: 'ru', ...over });
const state = (b) => ({ accounts: [account()], subsFindings: { acc: b } });

describe('planNotifies', () => {
  it('a subscriptionId that names an inherited property cannot break the planner', () => {
    const rows = [
      { subId: 'constructor', hash: H, title: 'Хитрая', at: now },
      { subId: 'toString', hash: H2, title: 'Тоже хитрая', at: now },
      { subId: 's3', hash: 'c'.repeat(40), title: 'Обычная', at: now },
    ];
    const plan = planNotifies(state({ rows, lastSent: 0 }), now, () => true);
    expect(plan.map((p) => p.subId).sort()).toEqual(['constructor', 's3', 'toString']);
    expect(plan.every((p) => p.rows.length === 1)).toBe(true);
  });
  it('one account can hold several letters of the same tick, and each finishes on its own', () => {
    const rows = [
      { subId: 's1', hash: H, title: 'Первая', at: now },
      { subId: 's2', hash: H2, title: 'Вторая', at: now },
    ];
    const c = claimNotices(state({ rows, lastSent: 0 }), now, () => true);
    expect(c.list.length).toBe(2);
    const done = finishNotice(c.state, c.list[0], true, now + 1);
    // the second letter is still owed: it must stay claimed for releaseStaleClaims
    expect(done.subsFindings.acc.claims.length).toBe(1);
    expect(done.subsFindings.acc.claims[0].rows.map((r: { hash: string }) => r.hash)).toEqual([H2]);
    const second = finishNotice(done, done.subsFindings.acc.claims[0], false, now + 2);
    expect(second.subsFindings.acc.claims).toEqual([]);
    expect(second.subsFindings.acc.rows.map((r: { hash: string }) => r.hash)).toEqual([H2]);
  });
  it('a live subscription named like an Object.prototype key is still planned', () => {
    // the first report creates b.off; a plain object would make b.off["constructor"] return the
    // inherited Object function and silence this subscription forever
    let s = recordFindings({ accounts: [account()] }, 'acc', parseReport(report({ subscriptionId: 'constructor', items: [{ infohash: H, title: 'Хитрая' }] })), now);
    s = recordFindings(s, 'acc', parseReport(report({ subscriptionId: 'toString', items: [{ infohash: H2, title: 'Тоже хитрая' }] })), now + 1);
    const plan = planNotifies(s, now + 2, () => true);
    expect(plan.map((p) => p.subId).sort()).toEqual(['constructor', 'toString']);
  });
  it('a letter in flight during a cancellation never returns after the switch comes back on', () => {
    const rows = [{ subId: 's1', hash: H, title: 'Первая', at: now, seen: now }];
    const c = claimNotices(state({ rows, lastSent: 0 }), now, () => true);
    const claim = c.list[0];
    // the person switches s1 off while that letter is being sent
    const cancelled = recordFindings(c.state, 'acc', { ok: true, notify: false, subIds: ['s1'], rows: [] }, now + 1);
    // ...and switches it back on
    const again = recordFindings(cancelled, 'acc', parseReport(report({ items: [{ infohash: H2, title: 'Новая' }] })), now + 2);
    // the old letter now fails: its rows are older than the cancel mark and must not come back
    const after = finishNotice(again, claim, false, now + 3);
    expect(after.subsFindings.acc.rows.map((r: { hash: string }) => r.hash)).toEqual([H2]);
    // and after the send pause a find reported post-cancel is planned normally
    const later = planNotifies(after, now + SEND_MIN_MS + 10, () => true);
    expect(later.length).toBe(1);
    expect(later[0].rows.map((r: { hash: string }) => r.hash)).toEqual([H2]);
  });
  it('needs a linked Telegram and rows', () => {
    const rows = [{ subId: 's1', hash: H, title: 'Раздача', at: now }];
    expect(planNotifies(state({ rows, lastSent: 0 }), now, () => true).length).toBe(1);
    expect(planNotifies({ accounts: [{ id: 'acc' }], subsFindings: { acc: { rows } } }, now, () => true)).toEqual([]);
    expect(planNotifies(state({ rows: [], lastSent: 0 }), now, () => true)).toEqual([]);
  });
  it('one letter per subscription, not one mixed batch', () => {
    const rows = [
      { subId: 's1', hash: H, title: 'Первая', at: now, subQuery: 'Дюна' },
      { subId: 's2', hash: H2, title: 'Вторая', at: now, subQuery: 'Терминатор' },
    ];
    const plan = planNotifies(state({ rows, lastSent: 0 }), now, () => true);
    expect(plan.length).toBe(2);
    expect(plan.map((p) => p.subId).sort()).toEqual(['s1', 's2']);
    const first = plan.find((p) => p.subId === 's1');
    expect(first.rows.map((r) => r.title)).toEqual(['Первая']);
    // the letter is built per batch, so its heading names the subscription it comes from
    expect(formatNotice(first.rows, 'ru')).toContain('Дюна');
    expect(formatNotice(first.rows, 'ru')).not.toContain('Терминатор');
  });
  it('respects the send interval and the subscription state', () => {
    const rows = [{ subId: 's1', hash: H, title: 'Раздача', at: now }];
    expect(planNotifies(state({ rows, notify: true, lastSent: now - 1000 }), now, () => true)).toEqual([]);
    expect(planNotifies(state({ rows, notify: true, lastSent: now - SEND_MIN_MS }), now, () => true).length).toBe(1);
    expect(planNotifies(state({ rows, notify: true, lastSent: 0 }), now, () => false)).toEqual([]);
  });
  it('drops stale finds and caps a batch', () => {
    const old = [{ subId: 's1', hash: H, title: 'давно', at: now - STALE_MS - 1 }];
    expect(planNotifies(state({ rows: old, notify: true, lastSent: 0 }), now, () => true)).toEqual([]);
    const many = Array.from({ length: BATCH_MAX + 3 }, (_, i) => ({ subId: 's1', hash: i.toString(16).padStart(40, '0'), title: 't' + i, at: now }));
    const plan = planNotifies(state({ rows: many, notify: true, lastSent: 0 }), now, () => true);
    expect(plan[0].rows.length).toBe(BATCH_MAX);
    expect(plan[0].chatId).toBe('55');
    expect(plan[0].lang).toBe('ru');
  });
  it('markSent removes exactly what was sent and starts the pause', () => {
    const rows = [{ subId: 's1', hash: H, title: 'a', at: now }, { subId: 's1', hash: H2, title: 'b', at: now }];
    const s = markSent(state({ rows, notify: true, lastSent: 0 }), 'acc', [rows[0]], now);
    expect(s.subsFindings.acc.rows.map((r) => r.hash)).toEqual([H2]);
    expect(s.subsFindings.acc.lastSent).toBe(now);
  });
  it('dropStale rewrites only what changed', () => {
    const s = state({ rows: [{ subId: 's1', hash: H, title: 'a', at: now - STALE_MS - 1 }, { subId: 's1', hash: H2, title: 'b', at: now }], notify: true });
    const next = dropStale(s, now);
    expect(next.subsFindings.acc.rows.map((r) => r.hash)).toEqual([H2]);
    expect(dropStale(next, now)).toBe(next);
  });
});

describe('formatNotice', () => {
  const rows = [{ subId: 's1', hash: H, title: 'Раздача', quality: 'WEB-DL', size: 5_000_000_000, subQuery: 'тест' }];
  it('writes a line per find in Russian', () => {
    const text = formatNotice(rows, 'ru');
    expect(text.split('\n')[0]).toBe('Новое по подписке: тест');
    expect(text).toContain('- Раздача (WEB-DL, 4.7 GB)');
  });
  it('falls back to English for an unknown language', () => {
    expect(formatNotice([{ subId: 's1', hash: H, title: 'X' }], 'kk').split('\n')[0]).toBe('New for your subscription');
    expect(formatNotice(rows, 'en')).toContain('- Раздача (WEB-DL, 4.7 GB)');
  });
});
