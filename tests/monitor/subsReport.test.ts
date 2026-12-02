import { describe, it, expect } from 'vitest';
import { REPORT_MAX, buildReport, reportFindings, reportSubscriptionOff } from '../../src/monitor/subsReport';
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
