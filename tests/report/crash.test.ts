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
