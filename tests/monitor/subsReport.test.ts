import { describe, it, expect, beforeEach } from 'vitest';
import { saveSubs } from '../../src/monitor/subs';
import { clearFlushBackoff, dropQueuedFor, flushReports, holdReport, lastReportState, reportTick, QUEUE_MAX, REPORT_MAX, buildReport, reportFindings, reportSubscriptionOff } from '../../src/monitor/subsReport';
import type { Finding, Subscription } from '../../src/monitor/types';

const H = 'a'.repeat(40);
const H2 = 'b'.repeat(40);
const sub = (over = {}) => ({ id: 's1', query: 'Дюна', notifyTelegram: true, ...over }) as unknown as Subscription;
const finding = (hash: string, title: string, over: Record<string, unknown> = {}, at = 1_700_000_000_000) =>
  ({ subId: 's1', key: hash, at, result: { Title: title, Hash: hash.toUpperCase(), source: 'rutracker', ...over } }) as unknown as Finding;

describe('buildReport', () => {
  it('sends only for a subscription the person switched on', () => {
    expect(buildReport(sub(), [finding(H, 'Дюна 2160p')])).toContain('Дюна 2160p');
    expect(buildReport(sub({ notifyTelegram: false }), [finding(H, 'Дюна')])).toBeNull();
    expect(buildReport(sub({ notifyTelegram: undefined }), [finding(H, 'Дюна')])).toBeNull();
    expect(buildReport(null as unknown as Subscription, [finding(H, 'Дюна')])).toBeNull();
  });
  it('carries the ids, the sizes and the time', () => {
    const body = JSON.parse(buildReport(sub(), [finding(H, 'Дюна', { sizeBytes: 4_200_000_000, Seed: 12 })])!);
    expect(body.subscriptionId).toBe('s1');
    expect(body.notifyTelegram).toBe(true);
    expect(body.query).toBe('Дюна');
    expect(body.items[0]).toEqual({ infohash: H, title: 'Дюна', size: 4_200_000_000, seeders: 12, at: 1_700_000_000_000 });
  });
  it('drops rows billing would reject anyway', () => {
    const body = JSON.parse(buildReport(sub(), [
      finding('nope', 'Без хэша'),
      finding(H, '   '),
      finding(H2, 'Годная'),
    ])!);
    expect(body.items.length).toBe(1);
    expect(body.items[0].infohash).toBe(H2);
  });
  it('takes the validated hash first and cleans the title', () => {
    const body = JSON.parse(buildReport(sub(), [{
      subId: 's1', key: 'k', at: 5,
      result: { Title: 'Дюна\r\n  2160p', Hash: 'zz', hash: H, source: 'x' },
    }] as unknown as Finding[])!);
    expect(body.items[0]).toEqual({ infohash: H, title: 'Дюна 2160p', at: 5 });
  });
  it('caps a batch and trims long titles', () => {
    const many = Array.from({ length: REPORT_MAX + 10 }, (_, i) => finding(i.toString(16).padStart(40, '0'), 'раздача ' + i));
    expect(JSON.parse(buildReport(sub(), many)!).items.length).toBe(REPORT_MAX);
    const long = JSON.parse(buildReport(sub(), [finding(H, 'х'.repeat(400))])!).items[0];
    expect(long.title.length).toBe(200);
  });
});

describe('reportSubscriptionOff', () => {
  it('tells billing to drop the queue of this subscription', async () => {
    const seen: Record<string, string>[] = [];
    const ok = await reportSubscriptionOff({} as never, 's1', (_c, body) => {
      seen.push(body);
      return Promise.resolve({ status: 200 });
    });
    expect(ok).toBe(true);
    expect(JSON.parse(seen[0].payload)).toEqual({ subscriptionId: 's1', notifyTelegram: false, items: [] });
  });
  it('an empty id, a refusal or a throw all come back false', async () => {
    expect(await reportSubscriptionOff({} as never, '', () => Promise.resolve({ status: 200 }))).toBe(false);
    expect(await reportSubscriptionOff({} as never, 's1', () => Promise.resolve({ status: 401 }))).toBe(false);
    expect(await reportSubscriptionOff({} as never, 's1', () => Promise.resolve({ ok: true }))).toBe(true);
    expect(await reportSubscriptionOff({} as never, 's1', () => Promise.reject(new Error('offline')))).toBe(false);
  });
});

describe('reportFindings offline queue', () => {
  beforeEach(() => {
    localStorage.clear();
    clearFlushBackoff();
    // flushReports drops a batch whose subscription is gone or switched off, so the queue tests need real ones
    saveSubs([
      { id: 's1', query: 'Дюна', quality: '', sources: null, notify: true, notifyTelegram: true, createdAt: 1 },
      { id: 'other', query: 'Другое', quality: '', sources: null, notify: true, notifyTelegram: true, createdAt: 1 },
    ] as unknown as Subscription[]);
  });
  const queue = () => JSON.parse(localStorage.getItem('tsp.subsReportQueue') || '[]');

  it('keeps a batch billing did not take and sends it on a later cycle', async () => {
    const payload = [finding(H, 'Дюна 2160p')];
    // the device is offline during the check
    expect(await reportFindings({} as never, sub(), payload, () => Promise.reject(new Error('offline')))).toBe(false);
    expect(queue().length).toBe(1);
    expect(JSON.parse(queue()[0]).items[0].infohash).toBe(H);
    expect(lastReportState()).toMatchObject({ ok: false });
    // a later cycle reaches the server: the queued batch goes out and the queue empties
    const sent: string[] = [];
    const res = await flushReports({} as never, (_c, body) => {
      sent.push(body.payload);
      return Promise.resolve({ status: 200 });
    });
    expect(res).toEqual({ sent: 1, left: 0 });
    expect(JSON.parse(sent[0]).items[0].infohash).toBe(H);
    expect(queue()).toEqual([]);
    expect(lastReportState()).toMatchObject({ ok: true, n: 1 });
  });

  it('stops at the first batch a dead network refuses and keeps the rest', async () => {
    await reportFindings({} as never, sub(), [finding(H, 'одна')], () => Promise.resolve({ status: 200 }));
    await reportFindings({} as never, sub(), [finding(H2, 'вторая')], () => Promise.reject(new Error('offline')));
    expect(queue().length).toBe(1);
    // two batches wait; the network is still dead
    await reportFindings({} as never, sub({ id: 's2' }), [finding('c'.repeat(40), 'третья')], () => Promise.reject(new Error('offline')));
    expect(queue().length).toBe(2);
    const out = await flushReports({} as never, () => Promise.reject(new Error('offline')));
    expect(out).toEqual({ sent: 0, left: 2 });
    expect(queue().length).toBe(2);
  });

  it('does not grow past the ceiling and never stores the same batch twice', async () => {
    for (let i = 0; i < QUEUE_MAX + 5; i++) {
      await reportFindings({} as never, sub(), [finding(i.toString(16).padStart(40, '0'), 'раздача ' + i)], () => Promise.reject(new Error('offline')));
    }
    expect(queue().length).toBe(QUEUE_MAX);
    // the same findings again: the queue stays exactly as it was, not one entry pushed out by a duplicate
    const again = [finding('d'.repeat(40), 'повтор')];
    await reportFindings({} as never, sub(), again, () => Promise.reject(new Error('offline')));
    const before = queue();
    await reportFindings({} as never, sub(), again, () => Promise.reject(new Error('offline')));
    expect(queue()).toEqual(before);
  });

  it('stores the batch before the request answers, so a destroyed page cannot lose it', async () => {
    let resolvePost: ((v: { status: number }) => void) | null = null;
    const p = reportFindings({} as never, sub(), [finding(H, 'Дюна')], () => new Promise((res) => { resolvePost = res; }));
    await Promise.resolve();
    // the answer has not come back yet (the page could be gone by then): the batch is already durable
    expect(queue().length).toBe(1);
    expect(JSON.parse(queue()[0]).items[0].infohash).toBe(H);
    resolvePost!({ status: 200 });
    expect(await p).toBe(true);
    // and it leaves the queue only once the server took it
    expect(queue()).toEqual([]);
  });

  it('keeps a batch that a check appended while the flush was in flight', async () => {
    await reportFindings({} as never, sub(), [finding(H, 'первая')], () => Promise.reject(new Error('offline')));
    let release: ((v: { status: number }) => void) | null = null;
    const flushing = flushReports({} as never, () => new Promise((res) => { release = res; }));
    await Promise.resolve();
    // another check runs during the flush and its own report fails
    await reportFindings({} as never, sub({ id: 's2' }), [finding(H2, 'вторая')], () => Promise.reject(new Error('offline')));
    release!({ status: 200 });
    const res = await flushing;
    expect(res.sent).toBe(1);
    // the batch written mid-flight survived the flush rewriting the queue
    expect(queue().length).toBe(1);
    expect(JSON.parse(queue()[0]).items[0].infohash).toBe(H2);
  });

  it('reports no state until something was actually attempted', () => {
    expect(lastReportState()).toBeNull();
  });

  it('counts a release without an infohash as nothing to queue', () => {
    // RuTracker and Anidub list rows with no hash until the detail page is opened: buildReport drops them, and
    // that must not look like a lost report (it would keep the find unseen and show it as new forever)
    holdReport({} as never, sub(), [finding('', 'Дюна без хэша')]);
    expect(queue()).toEqual([]);
  });

  it('keeps the newest batch when the storage is full by dropping the oldest waiting ones', async () => {
    await reportFindings({} as never, sub(), [finding(H, 'старая')], () => Promise.reject(new Error('offline')));
    expect(queue().length).toBe(1);
    const real = Storage.prototype.setItem;
    let writes = 0;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === 'tsp.subsReportQueue') {
        writes++;
        // the first attempt fails (a full phone), the retry after evicting the oldest waiting batch succeeds
        if (writes === 1) throw new Error('quota exceeded');
      }
      return real.call(this, k, v);
    };
    try {
      holdReport({} as never, sub({ id: 'other' }), [finding(H2, 'новая')]);
    } finally {
      Storage.prototype.setItem = real;
    }
    expect(writes).toBe(2);
    expect(queue().map((p: string) => JSON.parse(p).items[0].title)).toEqual(['новая']);
  });

  it('skips a batch that left the queue while the flush was running', async () => {
    await reportFindings({} as never, sub(), [finding(H, 'первая')], () => Promise.reject(new Error('offline')));
    await reportFindings({} as never, sub({ id: 'other' }), [finding(H2, 'вторая')], () => Promise.reject(new Error('offline')));
    expect(queue().length).toBe(2);
    const sent: string[] = [];
    const out = await flushReports({} as never, (_c, body) => {
      sent.push(JSON.parse(body.payload).subscriptionId);
      // the person switched the second subscription off and back on while the first one was on the wire
      if (sent.length === 1) dropQueuedFor('other');
      return Promise.resolve({ status: 200 });
    });
    expect(sent).toEqual(['s1']);
    expect(out.sent).toBe(1);
    expect(queue()).toEqual([]);
  });

  it('wakes the screen when the queue or the state changes', async () => {
    const before = reportTick.value;
    await reportFindings({} as never, sub(), [finding(H, 'Дюна')], () => Promise.reject(new Error('offline')));
    expect(reportTick.value).toBeGreaterThan(before);
  });

  it('waits before retrying a flush that the network refused', async () => {
    await reportFindings({} as never, sub(), [finding(H, 'одна')], () => Promise.reject(new Error('offline')));
    let tries = 0;
    const dead = () => {
      tries++;
      return Promise.reject(new Error('offline'));
    };
    expect((await flushReports({} as never, dead)).left).toBe(1);
    expect(tries).toBe(1);
    // the next subscription of the same run must not repeat the doomed request
    expect((await flushReports({} as never, dead)).left).toBe(1);
    expect(tries).toBe(1);
  });

  it('drops what a switched-off or deleted subscription had not sent', async () => {
    await reportFindings({} as never, sub(), [finding(H, 'Дюна')], () => Promise.reject(new Error('offline')));
    await reportFindings({} as never, sub({ id: 'other' }), [finding(H2, 'Другое')], () => Promise.reject(new Error('offline')));
    expect(queue().length).toBe(2);
    expect(dropQueuedFor('s1')).toBe(1);
    expect(queue().length).toBe(1);
    expect(JSON.parse(queue()[0]).subscriptionId).toBe('other');
    expect(dropQueuedFor('s1')).toBe(0);
  });

  it('does not send a batch whose subscription stopped wanting notices', async () => {
    await reportFindings({} as never, sub(), [finding(H, 'Дюна')], () => Promise.reject(new Error('offline')));
    expect(queue().length).toBe(1);
    // the person switched the notices off (or deleted the subscription) before the network came back
    saveSubs([{ id: 'other', query: 'Другое', quality: '', sources: null, notify: true, notifyTelegram: true, createdAt: 1 }] as unknown as Subscription[]);
    const seen: string[] = [];
    const out = await flushReports({} as never, (_c, body) => {
      seen.push(body.payload);
      return Promise.resolve({ status: 200 });
    });
    expect(out.sent).toBe(0);
    expect(seen).toEqual([]);
    expect(queue()).toEqual([]);
  });
});

describe('reportFindings', () => {
  it('posts the payload once and reports what billing said', async () => {
    const seen: { path: string; body: Record<string, string> }[] = [];
    const ok = await reportFindings({} as never, sub(), [finding(H, 'Дюна')], (_ctx, body) => {
      seen.push({ path: '/v1/subs/findings', body });
      return Promise.resolve({ status: 200 });
    });
    expect(ok).toBe(true);
    expect(seen.length).toBe(1);
    expect(JSON.parse(seen[0].body.payload).items[0].infohash).toBe(H);
  });
  it('a failure or a refusal is false, never a throw', async () => {
    expect(await reportFindings({} as never, sub(), [finding(H, 'x')], () => Promise.reject(new Error('offline')))).toBe(false);
    expect(await reportFindings({} as never, sub(), [finding(H, 'x')], () => Promise.resolve({ status: 401 }))).toBe(false);
    expect(await reportFindings({} as never, sub(), [], () => Promise.resolve({ status: 200 }))).toBe(false);
    expect(await reportFindings({} as never, sub({ notifyTelegram: false }), [finding(H, 'x')], () => Promise.resolve({ status: 200 }))).toBe(false);
  });
  it('a sender that throws synchronously still resolves', async () => {
    expect(await reportFindings({} as never, sub(), [finding(H, 'x')], () => {
      throw new Error('boom');
    })).toBe(false);
  });
});
