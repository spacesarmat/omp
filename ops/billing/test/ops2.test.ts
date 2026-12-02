import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { emptyState } from '../src/state.mjs';
import { createPromo, redeemPromo } from '../src/logic.mjs';
import { betaCohort, broadcastAudience, crashAffectedUsers, crashDetail, crashDraft, crashLogText, crashShotBytes, ingestCrash, setCrashStatus } from '../src/crashIn.mjs';
import { deviceKey } from '../src/desk.mjs';
import { verifyDump } from '../src/pgBackup.mjs';

describe('promo, crashes, beta, backup list', () => {
  it('rejects an expired promo and keeps a discount as credit', () => {
    let state = emptyState();
    state.accounts = [{ id: 'a1', telegramId: '1' }];
    state.subscriptions = [{ id: 's1', accountId: 'a1', product: 'jackett', paidUntil: Date.now() + 86400000, creditRub: 0 }];
    state.settings.priceRub = 100;
    const made = createPromo(state, { code: 'SALE', days: 1, maxUses: 2, now: 10, expiresAt: 20, discountPercent: 10 });
    state = made.state;
    const late = redeemPromo(state, { code: 'SALE', accountId: 'a1', now: 30 });
    expect(late.result.error).toBe('expired');
    const open = createPromo(state, { code: 'NOW1', days: 1, maxUses: 2, now: 10, discountPercent: 10 });
    const used = redeemPromo(open.state, { code: 'NOW1', accountId: 'a1', now: 11 });
    expect(used.result.error).toBeUndefined();
    const sub = used.state.subscriptions.find((s) => s.id === 's1');
    expect(sub.creditRub).toBe(10);
  });

  it('a discount without bonus days does not grant a free day', () => {
    let state = emptyState();
    state.accounts = [{ id: 'a1' }];
    const until = 1_000_000;
    state.subscriptions = [{ id: 's1', accountId: 'a1', product: 'jackett', paidUntil: until, creditRub: 0 }];
    state.settings.priceRub = 100;
    const made = createPromo(state, { code: 'OFF10', days: 0, maxUses: 1, now: 10, discountPercent: 10 });
    expect(made.result.promo.days).toBe(0);
    const used = redeemPromo(made.state, { code: 'OFF10', accountId: 'a1', now: 11 });
    const sub = used.state.subscriptions.find((s) => s.id === 's1');
    expect(sub.paidUntil).toBe(until);
    expect(sub.creditRub).toBe(10);
  });

  it('groups crashes, flags a regression and writes an issue draft', () => {
    const first = ingestCrash(emptyState(), { message: 'boom', stack: 'at main\n', version: '1.0.0', platform: 'phone' }, 10);
    expect(first.alert).toBe('new');
    expect(first.state.crashGroups).toHaveLength(1);
    const again = ingestCrash(first.state, { message: 'boom', stack: 'at main\n', version: '1.0.0', platform: 'phone' }, 20);
    expect(again.state.crashGroups[0].count).toBe(2);
    const fixed = setCrashStatus(again.state, again.state.crashGroups[0].id, 'fixed');
    const back = ingestCrash(fixed.state, { message: 'boom', stack: 'at main\n', version: '1.2.0', platform: 'phone' }, 30);
    expect(back.alert).toBe('regression');
    expect(back.group.regression).toBe(true);
    expect(crashDraft(back.group)).toContain('Регрессия');
    const redacted = ingestCrash(emptyState(), { message: 'see magnet:?xt=urn:btih:abc Bearer secret', stack: '1.2.3.4' }, 1);
    expect(redacted.group.title).not.toContain('magnet:?');
    expect(redacted.group.title).not.toContain('1.2.3.4');
  });

  it('keeps a quiet stack readable after a spike flooded the shared report ring', () => {
    let state = ingestCrash(emptyState(), { message: 'quiet', stack: 'at quiet\nline 9', version: '1.0.0', platform: 'phone' }, 10).state;
    for (let i = 0; i < 60; i++) {
      state = ingestCrash(state, { message: 'loud', stack: 'at loud\n' + i, version: '1.0.0', platform: 'tv' }, 20 + i).state;
    }
    expect((state.crashReports as unknown[]).length).toBeLessThanOrEqual(40);
    const quiet = (state.crashGroups as Record<string, never>[]).find((g) => g.title === 'quiet') as { id: string; stack: string };
    expect(quiet).toBeTruthy();
    expect((state.crashReports as { groupId: string }[]).some((r) => r.groupId === quiet.id)).toBe(false);
    expect(crashLogText(null, quiet as never)).toContain('at quiet');
  });

  it('aggregates platforms, hourly counts and samples inside a group', () => {
    const HOUR = 60 * 60 * 1000;
    const base = { message: 'boom', stack: 'at a\n', version: '1.0.0' };
    let state = ingestCrash(emptyState(), { ...base, platform: 'phone' }, 5 * HOUR).state;
    state = ingestCrash(state, { ...base, platform: 'tv', comment: 'падает при старте' }, 5 * HOUR + 1000).state;
    state = ingestCrash(state, { ...base, platform: 'phone' }, 7 * HOUR).state;
    state = ingestCrash(state, { ...base, platform: 'phone', version: '1.1.0' }, 8 * HOUR).state;
    const group = (state.crashGroups as Record<string, never>[])[0] as {
      id: string;
      count: number;
      platforms: { p: string; n: number }[];
      hourly: { t: number; v: number }[];
      comment: string;
      occurrences: { id: string; at: number; version: string; platform: string }[];
      kind: string;
    };
    expect(group.count).toBe(4);
    expect(group.platforms).toEqual([{ p: 'phone', n: 3 }, { p: 'tv', n: 1 }]);
    expect(group.hourly).toEqual([{ t: 5 * HOUR, v: 2 }, { t: 7 * HOUR, v: 1 }, { t: 8 * HOUR, v: 1 }]);
    expect(group.comment).toContain('падает при старте');
    expect(group.occurrences).toHaveLength(4);
    expect(group.occurrences[3]).toMatchObject({ version: '1.1.0', platform: 'phone' });
    expect(group.kind).toBe('error');
    const detail = crashDetail(state, group.id);
    expect(detail.occurrences[0].full).toBe(true);
    expect(detail.occurrences[0].at).toBe(8 * HOUR);
    const draft = crashDraft(group as never);
    expect(draft).toContain('Платформы: phone x3, tv x1');
    expect(draft).toContain('Слова пользователя: падает при старте');
    // The day window drops stale buckets, so an old group keeps only its last day of counts.
    const late = ingestCrash(state, { ...base, platform: 'phone' }, 60 * HOUR).state;
    expect((late.crashGroups as { hourly: { t: number }[] }[])[0].hourly).toEqual([{ t: 60 * HOUR, v: 1 }]);
  });

  it('clears the regression flag when a group is ignored and maps devices back to accounts', () => {
    const one = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', version: '1.0.0', platform: 'phone' }, 10);
    const fixed = setCrashStatus(one.state, one.group.id, 'fixed');
    const again = ingestCrash(fixed.state, { message: 'boom', stack: 'at a\n', version: '1.2.0', platform: 'phone' }, 20);
    expect(again.group.regression).toBe(true);
    const ignored = setCrashStatus(again.state, again.group.id, 'ignored');
    expect((ignored.state.crashGroups as { regression: boolean }[])[0].regression).toBe(false);

    const key = deviceKey('real-device-1');
    const withDevice = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', version: '1.0.0', platform: 'phone', device: key }, 30);
    const registry = new Map([['row-1', { device_id: 'real-device-1', account_id: 'a1', last_seen_at: 25 }]]);
    expect(crashAffectedUsers(withDevice.group, registry, [{ id: 'a1', telegramId: '77' }])).toEqual([{ deviceId: key.slice(0, 8), accountId: 'a1', who: '77', lastSeenAt: 25 }]);
    expect(crashAffectedUsers(withDevice.group, new Map(), [{ id: 'a1' }])).toEqual([]);
    expect(crashAffectedUsers(withDevice.group, null, [])).toEqual([]);
  });

  it('serves a stored screenshot only when it really is an image', () => {
    const pngWith = (w: number, h: number, idat: boolean) =>
      'data:image/png;base64,' +
      Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from([0, 0, 0, 13]),
        Buffer.from('IHDR'),
        Buffer.from([0, 0, 0, w, 0, 0, 0, h, 8, 0, 0, 0, 0]),
        Buffer.alloc(4),
        ...(idat ? [Buffer.from([0, 0, 0, 2]), Buffer.from('IDAT'), Buffer.from([1, 2]), Buffer.alloc(4)] : []),
        Buffer.from([0, 0, 0, 0]),
        Buffer.from('IEND'),
        Buffer.alloc(4),
      ]).toString('base64');
    // Byte length alone does not bound decoding: a small file can describe a huge canvas.
    const jpegSized = (h: number, w: number) =>
      'data:image/jpeg;base64,' +
      Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, (h >> 8) & 0xff, h & 0xff, (w >> 8) & 0xff, w & 0xff, 0x01, 0x11, 0x00]),
        Buffer.from([0xff, 0xfe, 0x00, 0x08]),
        Buffer.from('filler!!'),
        Buffer.from([0xff, 0xd9]),
      ]).toString('base64');
    const png = pngWith(1, 1, true);
    // A real 160-byte JPEG: APP0, DQT, SOF0, DHT, SOS with scan data and EOI. Headers alone are not a
    // picture, so the previous header-only fixture moved to the negative cases below.
    const realJpeg = () =>
      Buffer.from(
        '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==',
        'base64',
      );
    const jpegUrl = (b: Buffer) => 'data:image/jpeg;base64,' + b.toString('base64');
    const jpegResized = (h: number, w: number) => {
      const b = realJpeg();
      for (let i = 2; i + 9 < b.length; i++) {
        if (b[i] === 0xff && b[i + 1] >= 0xc0 && b[i + 1] <= 0xc3) {
          b.writeUInt16BE(h, i + 5);
          b.writeUInt16BE(w, i + 7);
          break;
        }
      }
      return jpegUrl(b);
    };
    const jpeg = jpegUrl(realJpeg());
    // FF fill bytes before a marker code are legal, and libjpeg-turbo skips them.
    const head = realJpeg();
    const jpegFilled = jpegUrl(Buffer.concat([head.slice(0, 2), Buffer.from([0xff, 0xff]), head.slice(3)]));
    const shot = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', version: '1.0.0', platform: 'phone', screenshot: png }, 40);
    const id = shot.group.id;
    const detail = crashDetail(shot.state, id);
    expect(detail.occurrences[0].shot).toBe(true);
    const reportId = detail.occurrences[0].id;
    expect(crashShotBytes(shot.state, id, reportId)).toMatchObject({ type: 'image/png' });

    const jpg = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', version: '1.0.0', platform: 'phone', screenshot: jpeg }, 41);
    expect(crashShotBytes(jpg.state, jpg.group.id, crashDetail(jpg.state, jpg.group.id).occurrences[0].id).type).toBe('image/jpeg');

    const filledShot = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', screenshot: jpegFilled }, 49);
    expect(crashShotBytes(filledShot.state, filledShot.group.id, crashDetail(filledShot.state, filledShot.group.id).occurrences[0].id).type).toBe('image/jpeg');

    // Byte length alone does not bound decoding: a small file can describe a huge canvas.
    const sizedOk = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', screenshot: jpegResized(640, 480) }, 47);
    expect(crashShotBytes(sizedOk.state, sizedOk.group.id, crashDetail(sizedOk.state, sizedOk.group.id).occurrences[0].id).type).toBe('image/jpeg');
    for (const [name, dims] of [
      ['side too long', [400, 9000]],
      ['too many pixels', [8000, 8000]],
    ] as [string, number[]][]) {
      const st = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', screenshot: jpegResized(dims[0], dims[1]) }, 48);
      expect(crashShotBytes(st.state, st.group.id, crashDetail(st.state, st.group.id).occurrences[0].id), name).toBeNull();
    }

    // Marker segments without SOS carry no pixels, the JPEG analogue of a PNG without IDAT.
    const headerOnly =
      'data:image/jpeg;base64,' +
      Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x02, 0x00, 0x03, 0x01, 0x11, 0x00]),
        Buffer.from([0xff, 0xfe, 0x00, 0x08]),
        Buffer.from('filler!!'),
        Buffer.from([0xff, 0xd9]),
      ]).toString('base64');
    const headless = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', screenshot: headerOnly }, 50);
    expect(crashShotBytes(headless.state, headless.group.id, crashDetail(headless.state, headless.group.id).occurrences[0].id)).toBeNull();

    // Well-formed chunks but no pixels: not an image a browser can show.
    for (const [name, broken] of [
      ['zero size', pngWith(0, 0, true)],
      ['no IDAT', pngWith(1, 1, false)],
    ] as [string, string][]) {
      const st = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', screenshot: broken }, 46);
      expect(crashShotBytes(st.state, st.group.id, crashDetail(st.state, st.group.id).occurrences[0].id), name).toBeNull();
    }

    // Bytes that are not a picture never leave the server as one.
    const text = 'data:image/png;base64,' + Buffer.from('not an image at all, just text here').toString('base64');
    const bad = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', screenshot: text }, 42);
    expect(crashShotBytes(bad.state, bad.group.id, crashDetail(bad.state, bad.group.id).occurrences[0].id)).toBeNull();

    const svg = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', screenshot: 'data:image/svg+xml;base64,AAAA' }, 43);
    expect(crashShotBytes(svg.state, svg.group.id, crashDetail(svg.state, svg.group.id).occurrences[0].id)).toBeNull();

    // Right signature, no structure: served as an image this would be a broken picture in the dialog.
    const fake =
      'data:image/png;base64,' +
      Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 0x41)]).toString('base64');
    const fak = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n', screenshot: fake }, 45);
    expect(crashShotBytes(fak.state, fak.group.id, crashDetail(fak.state, fak.group.id).occurrences[0].id)).toBeNull();

    // No screenshot at all: the case is reported as such instead of an empty image.
    const bare = ingestCrash(emptyState(), { message: 'boom', stack: 'at a\n' }, 44);
    expect(crashDetail(bare.state, bare.group.id).occurrences[0].shot).toBe(false);
    expect(crashShotBytes(bare.state, bare.group.id, crashDetail(bare.state, bare.group.id).occurrences[0].id)).toBeNull();
  });

  it('puts a stable share of devices into the beta and lists telegram audiences', () => {
    const id = 'device-1';
    expect(betaCohort(id, 100)).toBe(true);
    expect(betaCohort(id, 0)).toBe(false);
    expect(betaCohort(id, 10)).toBe(betaCohort(id, 10));
    const state = emptyState();
    state.accounts = [
      { id: 'a', telegramId: '10' },
      { id: 'b', telegramId: '20' },
    ];
    state.subscriptions = [{ id: 's', accountId: 'a', product: 'jackett', paidUntil: Date.now() + 1000 }];
    expect(broadcastAudience(state, 'active', Date.now())).toEqual(['10']);
    expect(broadcastAudience(state, 'lapsed', Date.now())).toEqual(['20']);
  });

  it('treats a pg_restore list failure as a failed check and does not restore', async () => {
    const result = await verifyDump('/tmp/missing.dump', () => {
      const child = new EventEmitter() as EventEmitter & { stderr: EventEmitter };
      child.stderr = new EventEmitter();
      setTimeout(() => child.emit('close', 1), 0);
      return child;
    });
    expect(result.ok).toBe(false);
  });
});
