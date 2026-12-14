import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { checkSubscription, type SearchFn } from '../../src/monitor/check';
import { addSubscription, FOUND_KEY } from '../../src/monitor/subs';
import { setSubsReportSender } from '../../src/monitor/subsReport';
import type { Subscription } from '../../src/monitor/types';
import type { SearchAllOptions, SearchHandle } from '../../src/sources/search';
import type { SourceContext, SourceResult } from '../../src/sources/types';

const H = 'a'.repeat(40);
const H2 = 'b'.repeat(40);

const ctx: SourceContext = {
  http: { get: () => Promise.reject(new Error('no')), post: () => Promise.reject(new Error('no')), clearCookies: () => Promise.resolve() },
  client: null,
};

function res(Title: string, extra?: Partial<SourceResult>): SourceResult {
  // a result is new only when the source that listed it has answered this subscription before
  return { Title, Categories: '', Size: '', CreateDate: '', Tracker: 'rutor', Link: '', Magnet: '', Hash: '', Peer: 0, Seed: 10, source: 'rutor', sources: ['rutor'], ...extra };
}

function fakeSearch(pages: { [query: string]: SourceResult[] }): SearchFn {
  return (query: string, _opts: SearchAllOptions): SearchHandle => ({
    sourceIds: ['rutor'],
    results: () => (pages[query] || []).slice(),
    pending: () => [],
    answered: () => ['rutor'],
    failed: () => [],
    done: Promise.resolve(),
    cancel: () => undefined,
  });
}

const sub = (over: Partial<Subscription>): Subscription =>
  // no quality filter: the fixture titles are plain, and filterForSubscription would drop them
  addSubscription({ query: 'Дюна', quality: '', sources: null, notify: true, ...over }, 1000)!;

let posts: Record<string, string>[] = [];

beforeEach(() => {
  localStorage.clear();
  posts = [];
});
afterEach(() => setSubsReportSender(null));

describe('a subscription check reports its new finds', () => {
  it('reports the new one after the first check remembered the old', async () => {
    setSubsReportSender((_c, body) => {
      posts.push(body);
      return Promise.resolve({ status: 200 });
    });
    const s = sub({ notifyTelegram: true });
    const old = res('Дюна 2160p', { hash: H });
    await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [old] }), now: 1001 });
    // the first check only learns what is already there
    expect(posts.length).toBe(0);
    await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [old, res('Дюна IMAX', { hash: H2 })] }), now: 1002 });
    expect(posts.length).toBe(1);
    const payload = JSON.parse(posts[0].payload);
    expect(payload.subscriptionId).toBe(s.id);
    expect(payload.notifyTelegram).toBe(true);
    expect(payload.items.map((r: { infohash: string }) => r.infohash)).toEqual([H2]);
  });
  it('says nothing when the person did not switch Telegram on', async () => {
    setSubsReportSender((_c, body) => {
      posts.push(body);
      return Promise.resolve({ status: 200 });
    });
    const s = sub({ notifyTelegram: false });
    await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [res('Дюна 2160p', { hash: H })] }), now: 1001 });
    await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [res('Дюна 2160p', { hash: H }), res('Дюна IMAX', { hash: H2 })] }), now: 1002 });
    expect(posts.length).toBe(0);
  });
  it('a refused report does not break the check', async () => {
    setSubsReportSender(() => Promise.reject(new Error('offline')));
    const s = sub({ notifyTelegram: true });
    await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [res('Дюна 2160p', { hash: H })] }), now: 1001 });
    const out = await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [res('Дюна 2160p', { hash: H }), res('Дюна IMAX', { hash: H2 })] }), now: 1002 });
    expect(out.findings.length).toBe(1);
  });

  it('a find that did not reach the store is not reported to billing', async () => {
    setSubsReportSender((_c, body) => {
      posts.push(body);
      return Promise.resolve({ status: 200 });
    });
    const s = sub({ notifyTelegram: true });
    const old = res('Дюна 2160p', { hash: H });
    await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [old] }), now: 1001 });
    const fresh = res('Дюна IMAX', { hash: H2 });
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === FOUND_KEY) throw new Error('quota exceeded');
      return real.call(this, k, v);
    };
    let refused: Awaited<ReturnType<typeof checkSubscription>>;
    try {
      refused = await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [old, fresh] }), now: 1002 });
    } finally {
      Storage.prototype.setItem = real;
    }
    expect(refused.lost!.map((f) => f.result.Title)).toEqual(['Дюна IMAX']);
    // billing never hears about it: a claimed row nobody can see would be lost for good
    expect(posts.length).toBe(0);
    // with the store writable again the next check reports it for real
    await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [old, fresh] }), now: 1003 });
    expect(posts.length).toBe(1);
  });

  it('a batch the store could not keep whole still reports what is stored', async () => {
    setSubsReportSender((_c, body) => {
      posts.push(body);
      return Promise.resolve({ status: 200 });
    });
    const s = sub({ notifyTelegram: true });
    // FOUND_MAX is 100: a run reporting more leaves the last of them out of the store
    const many = Array.from({ length: 102 }, (_, i) => res('Дюна ' + i, { hash: String(i).padStart(2, '0').repeat(20) }));
    await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: [many[0]] }), now: 1001 });
    const out = await checkSubscription(ctx, s, { search: fakeSearch({ Дюна: many }), now: 1002 });
    expect(out.findings).toHaveLength(101);
    expect(out.lost!.map((f) => f.result.Title)).toEqual(['Дюна 101']);
    // the stored part is announced: skipping the whole batch would hide those releases forever, they are seen already
    expect(posts.length).toBe(1);
    const titles = JSON.parse(posts[0].payload).items.map((r: { title: string }) => r.title);
    expect(titles).toContain('Дюна 1');
    expect(titles).not.toContain('Дюна 101');
  });
});
