import { describe, expect, it } from 'vitest';
import {
  buildCrash,
  crashBody,
  crashFingerprint,
  crumb,
  formatCrashReport,
  ingestNativeQueue,
  queuedCrashReports,
  recentCrashReports,
  clearCrashReports,
  queueCrash,
} from '../../src/report/crash';

describe('crash report contract', () => {
  it('scrubs secrets and keeps the same fingerprint for the same stack', () => {
    crumb('screen library');
    const a = buildCrash({ kind: 'window', message: 'Bearer abc magnet:?xt=secret', stack: 'at run (app.js:10:2)', platform: 'phone' });
    expect(a.message).not.toContain('abc');
    expect(a.message).not.toContain('xt=secret');
    expect(a.crumbs.join(' ')).toContain('screen');
    expect(crashFingerprint('x', 'at run (app.js:10:2)')).toBe(crashFingerprint('y', 'at run (app.js:99:1)'));
    const body = crashBody(a, true);
    expect(body.diagnostics).toBe('1');
    expect(body.payload).toContain('phone');
  });

  it('formatCrashReport keeps a full multi-line stack (the ring log flattens it to one 300-char line)', () => {
    const long = Array.from({ length: 35 }, (_, i) => 'at frame' + i + ' (Runner.kt:' + i + ':1)').join('\n');
    const r = buildCrash({ kind: 'native', message: 'boom', stack: long, platform: 'phone' });
    const txt = formatCrashReport(r);
    expect(txt).toContain('# native');
    expect(txt.split('\n').length).toBeGreaterThan(10);
    expect(txt).toContain('at frame30'); // a deep frame survives, unlike log()'s 300-char/whitespace-collapse
    expect(txt.length).toBeGreaterThan(300);
  });

  it('keeps the upload body inside the limit billing reads and drops the picture first', async () => {
    // billing reads /v1/crash with a 256 KiB body cap; one Cyrillic character costs six bytes once form
    // encoded. Without a budget the whole report is rejected and the queue never drains.
    const { log, clearLog } = await import('../../src/lib/log');
    clearLog();
    for (let i = 0; i < 500; i++) {
      log('error', 'server', 'ошибка загрузки списка раздач номер ' + i + ' с длинным кириллическим описанием проблемы воспроизведения на устройстве');
    }
    const big = 'data:image/jpeg;base64,' + 'A'.repeat(50000);
    const r = buildCrash({ kind: 'window', message: 'boom', stack: 'at run (a.js:1:1)', platform: 'phone', screenshot: big });
    const encoded = new URLSearchParams(crashBody(r, true)).toString();
    expect(encoded.length).toBeLessThanOrEqual(262144);
    expect(r.screenshot).toBe('');
    expect(r.logs.length).toBeLessThan(60000);
    // A small body keeps the picture: the same budget must not throw useful data away.
    clearLog();
    const small = buildCrash({ kind: 'window', message: 'boom', stack: 'at run (a.js:1:1)', platform: 'phone', screenshot: 'data:image/jpeg;base64,' + 'B'.repeat(4000) });
    expect(small.screenshot).not.toBe('');
    expect(new URLSearchParams(crashBody(small, true)).toString().length).toBeLessThanOrEqual(262144);
  });

  it('keeps the failure that was still going when the crash happened', async () => {
    const { log, clearLog } = await import('../../src/lib/log');
    clearLog();
    for (let i = 0; i < 60; i++) log('info', 'app', 'фон ' + i + ' ' + 'х'.repeat(200));
    log('error', 'server', 'падает до сих пор');
    for (let i = 0; i < 380; i++) log('info', 'app', 'позже ' + i + ' ' + 'х'.repeat(200));
    log('error', 'server', 'падает до сих пор');
    const r = buildCrash({ kind: 'window', message: 'boom', stack: 'at x (a.js:1:1)', platform: 'phone' });
    // the block is longer than the cap: the folded row sits near the front of the ring but is the
    // freshest by its last occurrence, so it has to survive the cut
    expect(r.logs).toContain('падает до сих пор (x2)');
    expect(r.logs).not.toContain('фон 0 ');
  });

  it('keeps the newest log lines when the block is trimmed', async () => {
    // the ring holds hours of failures; the point of a report is what happened last
    const { log, clearLog } = await import('../../src/lib/log');
    clearLog();
    for (let i = 0; i < 500; i++) log('error', 'app', 'строка ' + i + ' ' + 'х'.repeat(150));
    const r = buildCrash({ kind: 'window', message: 'boom', stack: 'at x (a.js:1:1)', platform: 'phone' });
    expect(r.logs).toContain('строка 499');
    expect(r.logs).not.toContain('строка 1 ');
    expect(r.logs.length).toBeLessThanOrEqual(60000);
  });

  it('measures text with a lone surrogate, which encodeURIComponent cannot survive', async () => {
    // Chrome 61 and WebView 66 (both still supported) predate ES2019 well-formed JSON.stringify, so a
    // half of a split emoji survives into the serialized payload, and scrub keeps it in the log text.
    // The size count must not throw on it, or the report is lost before it is ever saved.
    const { wireBytes } = await import('../../src/report/crash');
    const { log, clearLog, logEntries } = await import('../../src/lib/log');
    clearLog();
    log('error', 'app', 'поломка \uD83D хвост строки');
    const entry = logEntries()[logEntries().length - 1].x;
    expect(() => encodeURIComponent(entry)).toThrow(URIError);
    expect(() => wireBytes(entry)).not.toThrow();
    expect(wireBytes(entry)).toBeGreaterThan(entry.length);
    expect(wireBytes('abc')).toBe(3);
    expect(wireBytes('ааа')).toBe(18);
    const r = buildCrash({ kind: 'window', message: 'boom', stack: 'at run (a.js:1:1)', platform: 'phone' });
    expect(r.logs).toContain('поломка');
    // the report line carries its own time: the ring spans days, and a reader must see when it happened
    expect(r.logs).toMatch(/^\d\d-\d\d \d\d:\d\d error app поломка/);
    expect(() => crashBody(r, true)).not.toThrow();
    expect(new URLSearchParams(crashBody(r, true)).toString().length).toBeLessThanOrEqual(262144);
  });

  it('drops queued pixels once diagnostics are turned off', async () => {
    // A report queued while diagnostics were on must not keep a screenshot on the device after the
    // user switched them off; the text report still waits for delivery.
    const { flushCrashes } = await import('../../src/report/crash');
    const { settings } = await import('../../src/store/settings');
    const { clearLog } = await import('../../src/lib/log');
    clearLog();
    settings.value.diagnostics = true;
    const r = queueCrash({ kind: 'window', message: 'queued pixels', stack: 'at run (q.js:1:1)', platform: 'phone', screenshot: 'data:image/jpeg;base64,' + 'Q'.repeat(2000) }, Date.now());
    expect((r as { screenshot: string }).screenshot).not.toBe('');
    settings.value.diagnostics = false;
    await flushCrashes(() => ({}) as never);
    const stored = queuedCrashReports().find((x) => x.message === 'queued pixels');
    expect(stored).toBeTruthy();
    expect(stored?.screenshot).toBe('');
    settings.value.diagnostics = true;
  });

  it('does not keep the screenshot in local history', async () => {
    // The ring log is module state shared with the test above; the picture only survives a small body.
    const { clearLog } = await import('../../src/lib/log');
    clearLog();
    const r = queueCrash({ kind: 'window', message: 'history boom', stack: 'at run (h.js:1:1)', platform: 'phone', screenshot: 'data:image/jpeg;base64,' + 'C'.repeat(2000) }, Date.now());
    expect(r).toBeTruthy();
    expect((r as { screenshot: string }).screenshot).not.toBe('');
    const recent = recentCrashReports();
    const stored = recent[recent.length - 1];
    expect(stored.message).toBe((r as { message: string }).message);
    expect(stored.screenshot).toBe('');
  });

  it('ingestNativeQueue splits crash-queue.txt blocks into separate reports (an ANR after a crash is not dropped)', () => {
    const queue =
      'crash\nRuntimeException: boom\n\tat a\n\tat b\n---\n' +
      'anr\nuptime=123ms free=20/256MB\n\tat c\n\tat d\n---\n';
    const before = queuedCrashReports().length;
    const n = ingestNativeQueue(queue, 'phone');
    expect(n).toBe(2);
    const after = queuedCrashReports();
    expect(after.length).toBe(before + 2);
    const kinds = after.slice(before).map((r) => r.kind);
    expect(kinds).toEqual(expect.arrayContaining(['crash', 'anr']));
    const anr = after.slice(before).find((r) => r.kind === 'anr');
    expect(anr && anr.stack).toContain('at c');
    const crash = after.slice(before).find((r) => r.kind === 'crash');
    expect(crash && crash.message).toContain('boom');
  });

  it('keeps a local history that survives, and Clear empties queue + history', () => {
    clearCrashReports();
    const rep = queueCrash({ kind: 'native', message: 'clearprobe-' + Date.now(), stack: 'at zzz (X.kt:1:1)', platform: 'phone' });
    expect(rep).not.toBeNull();
    expect(recentCrashReports().some((r) => r.message.startsWith('clearprobe-'))).toBe(true);
    expect(queuedCrashReports().some((r) => r.message.startsWith('clearprobe-'))).toBe(true);
    clearCrashReports();
    expect(recentCrashReports().length).toBe(0);
    expect(queuedCrashReports().length).toBe(0);
  });

  it('fingerprint keeps distinct ANRs that share a prefix but differ deeper, while identical hangs still group', () => {
    const prefix = ['uptime=1ms free=1/1MB']
      .concat(Array.from({ length: 7 }, (_, i) => 'at sharedFrame (A.kt:1:1)'))
      .join('\n');
    const a = crashFingerprint('anr', prefix + '\nat alphaHang (B.kt:1:1)');
    const b = crashFingerprint('anr', prefix + '\nat betaHang (C.kt:9:9)');
    expect(a).not.toBe(b); // the second, different hang is no longer deduped as a "repeat"
    const i1 = crashFingerprint('anr', prefix + '\nat alphaHang (B.kt:1:1)');
    const i2 = crashFingerprint('anr', prefix + '\nat alphaHang (B.kt:22:33)');
    expect(i1).toBe(i2); // line numbers normalized → the same hang still groups
  });
});
