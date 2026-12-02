// Crash reports: last log lines, breadcrumbs, offline queue. Secrets are scrubbed before they are stored.
import { billingPost } from '../billing/client';
import { withDeviceToken } from '../billing/tokens';
import { logEntries, recentEntries, reportLine, scrub } from '../lib/log';
import { loadJson, saveJson, isObject } from '../store/storage';
import { settings } from '../store/settings';
import { APP_VERSION } from '../version';
import type { SourceContext } from '../sources/types';

const KEY = 'omp.crashQueue';
const RECENT = 'omp.crashRecent';
const MAX_QUEUE = 20;
const MAX_RECENT = 10;
const HOUR = 60 * 60 * 1000;
/** Largest picture we even try to attach; the server keeps 120000 characters, the form must stay smaller. */
const CRASH_SHOT_LIMIT = 60000;
/** Character ceiling of the log block itself; the newest lines are the ones kept. */
const CRASH_LOG_MAX = 60000;
/** Estimated form-encoded ceiling for /v1/crash; billing reads the body with a 256 KiB cap. */
const CRASH_BODY_LIMIT = 240000;

export type CrashReport = {
  kind: string;
  message: string;
  stack: string;
  logs: string;
  crumbs: string[];
  comment: string;
  screenshot: string;
  version: string;
  platform: string;
  at: number;
  fingerprint: string;
};

const crumbs: string[] = [];
const seen = new Map<string, number>();

export function crumb(text: string): void {
  const line = scrub(String(text || '')).slice(0, 160);
  if (!line) return;
  crumbs.push(line);
  if (crumbs.length > 40) crumbs.shift();
}

export function crashFingerprint(message: string, stack: string): string {
  // Use the whole (already-capped) stack, not just the first 8 lines: two ANRs that share the context line and
  // first frames but diverge deeper are distinct hangs and must not dedup into one. Digit/line normalization keeps
  // genuinely identical crashes grouping.
  const src = (stack || message || '').split('\n').slice(0, 40).join('\n').replace(/:\d+:\d+/g, '').replace(/\d+/g, '#');
  let h = 2166136261;
  for (let i = 0; i < src.length; i++) h = Math.imul(h ^ src.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}

function scrubStack(stack: string): string {
  const lines = String(stack || '').split('\n').slice(0, 40);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) out.push(scrub(lines[i]));
  const text = out.join('\n');
  return text.length > 4000 ? text.slice(0, 4000) : text;
}

/** Characters encodeURIComponent leaves alone; everything else costs three bytes as %XX. */
const WIRE_SAFE = /[A-Za-z0-9\-_.!~*'()]/;

/**
 * Size of a string once form encoded, counted by hand. encodeURIComponent throws URIError on a lone
 * surrogate, and the supported old engines (Chrome 61, WebView 66) leave a half of a split emoji in
 * text, so a size estimate must never be able to lose the report it measures.
 */
export function wireBytes(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) {
      n += WIRE_SAFE.test(text[i]) ? 1 : 3;
    } else if (c < 0x800) {
      n += 6;
    } else if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        n += 12;
        i++;
      } else {
        n += 9;
      }
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      n += 9;
    } else {
      n += 9;
    }
  }
  return n;
}

/** Tail slice that cannot end on half of a surrogate pair. */
function tail(text: string, take: number): string {
  let out = text.slice(Math.max(0, text.length - take));
  const first = out.charCodeAt(0);
  if (first >= 0xdc00 && first <= 0xdfff) out = out.slice(1);
  const last = out.charCodeAt(out.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  return out;
}

export function buildCrash(part: { kind: string; message: string; stack?: string; comment?: string; screenshot?: string; platform: string }): CrashReport {
  const message = scrub(part.message || '').slice(0, 500);
  const stack = scrubStack(part.stack || '');
  // the newest lines are the point of a crash report: a folded row keeps the place of its first
  // occurrence in the ring, so the cut and the cap both go by when the event last happened
  const logLines = recentEntries(logEntries(), 500)
    .reverse()
    .map(reportLine);
  let logs = '';
  for (let i = logLines.length - 1; i >= 0; i--) {
    const next = logs ? logLines[i] + '\n' + logs : logLines[i];
    if (next.length > CRASH_LOG_MAX) break;
    logs = next;
  }
  let screenshot = part.screenshot && part.screenshot.length <= CRASH_SHOT_LIMIT ? part.screenshot : '';
  let keptLogs = logs;
  const cost = (shot: string, logText: string) =>
    wireBytes(
      JSON.stringify({
        kind: part.kind,
        message,
        stack,
        logs: logText,
        crumbs: crumbs.slice(),
        comment: scrub(part.comment || '').slice(0, 1000),
        screenshot: shot,
        version: APP_VERSION,
        platform: part.platform,
      }),
    );
  // billing reads /v1/crash with a 256 KiB body cap, and Cyrillic costs up to 9 bytes per character
  // once form encoded. Without this bound the whole report (not only the picture) is rejected by the
  // server, the queue never drains and every later report queues up behind it.
  if (screenshot && cost(screenshot, keptLogs) > CRASH_BODY_LIMIT) screenshot = '';
  if (cost(screenshot, keptLogs) > CRASH_BODY_LIMIT) {
    let lo = 0;
    let hi = keptLogs.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (cost(screenshot, tail(keptLogs, mid)) <= CRASH_BODY_LIMIT) lo = mid;
      else hi = mid - 1;
    }
    keptLogs = tail(keptLogs, lo);
  }
  return {
    kind: part.kind,
    message,
    stack,
    logs: keptLogs,
    crumbs: crumbs.slice(),
    comment: scrub(part.comment || '').slice(0, 1000),
    screenshot,
    version: APP_VERSION,
    platform: part.platform,
    at: Date.now(),
    fingerprint: crashFingerprint(message, stack),
  };
}

function readQueue(): CrashReport[] {
  const raw = loadJson<unknown>(KEY, [], Array.isArray);
  if (!Array.isArray(raw)) return [];
  const list = raw.filter((r) => isObject(r) && typeof r.message === 'string') as CrashReport[];
  if (settings.value.diagnostics === false && list.some((r) => r.screenshot)) {
    // Turning diagnostics off must not leave a screenshot of the user's screen on the device waiting
    // for the switch to come back on. Text reports stay queued; pixels do not. Done on every read, so
    // no caller has to remember to flush first.
    saveJson(
      KEY,
      list.map((r) => (r.screenshot ? { ...r, screenshot: '' } : r)),
    );
    return list.map((r) => (r.screenshot ? { ...r, screenshot: '' } : r));
  }
  return list;
}

/** Bounded local history that survives a successful upload, so the on-device export always has the last reports. */
function pushRecent(report: CrashReport): void {
  const raw = loadJson<unknown>(RECENT, [], Array.isArray);
  const list = (Array.isArray(raw) ? raw : []).filter((r) => isObject(r) && typeof r.message === 'string') as CrashReport[];
  // The picture is for the server report only. The on-device export never reads it, so keeping it
  // here would store a screenshot of the user's screen in local history for no purpose.
  const copy: CrashReport = report.screenshot ? { ...report, screenshot: '' } : report;
  saveJson(RECENT, list.concat([copy]).slice(-MAX_RECENT));
}

export function queueCrash(part: { kind: string; message: string; stack?: string; comment?: string; screenshot?: string; platform: string }, now = Date.now()): CrashReport | null {
  if (settings.value.diagnostics === false) return null;
  const report = buildCrash(part);
  const last = seen.get(report.fingerprint) || 0;
  if (now - last < HOUR && part.kind !== 'manual') return null;
  seen.set(report.fingerprint, now);
  const next = readQueue().concat([report]).slice(-MAX_QUEUE);
  saveJson(KEY, next);
  pushRecent(report);
  return report;
}

export function crashBody(report: CrashReport, diagnostics: boolean): { [key: string]: string } {
  return {
    diagnostics: diagnostics ? '1' : '0',
    payload: JSON.stringify({
      kind: report.kind,
      message: report.message,
      stack: report.stack,
      logs: report.logs,
      crumbs: report.crumbs,
      comment: report.comment,
      screenshot: report.screenshot,
      version: report.version,
      platform: report.platform,
    }),
  };
}

let boundCrash: (() => SourceContext) | null = null;
let crashChain: Promise<boolean> = Promise.resolve(false);

function dropReport(report: CrashReport): void {
  saveJson(
    KEY,
    readQueue().filter((r) => !(r.at === report.at && r.fingerprint === report.fingerprint)),
  );
}

function drain(ctx: () => SourceContext): Promise<boolean> {
  if (settings.value.diagnostics === false) return Promise.resolve(false);
  const queued = readQueue();
  if (!queued.length) return Promise.resolve(true);
  const report = queued[0];
  type PostResult = Awaited<ReturnType<typeof billingPost>>;
  return withDeviceToken(ctx(), (headers) => {
      // The token step can await a network refresh, and diagnostics may have been switched off while
      // it was in flight. Nothing is sent then - and status 0 keeps the report queued as before.
      if (settings.value.diagnostics === false) return Promise.resolve({ status: 0 } as PostResult);
      return billingPost(ctx(), '/v1/crash', crashBody(report, true), { headers, timeoutMs: 12000 });
    })
    .then((res) => {
      if (res.status !== 200) return false;
      dropReport(report);
      return drain(ctx);
    })
    .catch(() => false);
}

/** Sends queued reports now and again when the network returns. A failed send stays queued. */
export function flushCrashes(ctx: () => SourceContext): Promise<boolean> {
  boundCrash = ctx;
  crashChain = crashChain.then(() => drain(ctx)).catch(() => false);
  return crashChain;
}

export function installCrashHooks(platform: string, ctx?: () => SourceContext): void {
  if (ctx) boundCrash = ctx;
  if (typeof window === 'undefined') return;
  window.addEventListener('online', () => {
    if (boundCrash) void flushCrashes(boundCrash);
  });
  const keep = (part: { kind: string; message: string; stack?: string }) => {
    if (!queueCrash({ ...part, platform })) return;
    if (boundCrash) void flushCrashes(boundCrash);
  };
  window.addEventListener('error', (ev: ErrorEvent) => {
    keep({ kind: 'window', message: ev && ev.message ? ev.message : 'error', stack: ev && ev.error && ev.error.stack ? String(ev.error.stack) : '' });
  });
  window.addEventListener('unhandledrejection', (ev: PromiseRejectionEvent) => {
    const reason = ev ? ev.reason : null;
    const message = reason && typeof reason === 'object' && typeof (reason as { message?: string }).message === 'string' ? (reason as { message: string }).message : String(reason || 'rejection');
    const stack = reason && typeof reason === 'object' && typeof (reason as { stack?: string }).stack === 'string' ? (reason as { stack: string }).stack : '';
    keep({ kind: 'rejection', message, stack });
  });
}

export function sendManualReport(ctx: () => SourceContext, platform: string, comment: string, screenshot: string): Promise<boolean> {
  if (settings.value.diagnostics === false) return Promise.resolve(false);
  const report = queueCrash({ kind: 'manual', message: comment || 'user report', comment, screenshot, platform }, Date.now());
  if (!report) return Promise.resolve(false);
  return flushCrashes(ctx);
}

/** Queued (not yet delivered) crash reports, oldest first. Lets the device surface the full report, not just ring lines. */
export function queuedCrashReports(): CrashReport[] {
  return readQueue();
}

/** Local history that survives a successful upload — the device export uses this so online reports are never lost. */
export function recentCrashReports(): CrashReport[] {
  const raw = loadJson<unknown>(RECENT, [], Array.isArray);
  return (Array.isArray(raw) ? raw : []).filter((r) => isObject(r) && typeof r.message === 'string') as CrashReport[];
}

/** Clears both the upload queue and the export history (and the dedup cache), used by the Log screen's Clear action. */
export function clearCrashReports(): void {
  saveJson(KEY, []);
  saveJson(RECENT, []);
  seen.clear();
}

/** A single report as readable text: header + message + full (multiline) stack + crumbs + a bounded log tail. */
export function formatCrashReport(r: CrashReport): string {
  const lines = [
    '# ' + r.kind + ' @ ' + r.at + ' · v' + r.version + ' · ' + r.platform + ' · ' + r.fingerprint,
    r.message || '(no message)',
  ];
  if (r.stack) lines.push(r.stack);
  if (r.crumbs && r.crumbs.length) lines.push('crumbs: ' + r.crumbs.join(' | '));
  if (r.logs) lines.push('--- last logs ---', r.logs.split('\n').slice(-120).join('\n'));
  return lines.join('\n');
}

/**
 * Splits the native crash-queue.txt (blocks of "<kind>\n<body>" separated by "---") into one report per block.
 * Prevents a later block (e.g. an ANR after a crash) from being dropped by buildCrash's first-40-lines cap.
 */
export function ingestNativeQueue(text: string, platform: string): number {
  if (!text) return 0;
  const blocks = String(text).split(/\n---\n?/);
  let queued = 0;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i].trim();
    if (!block) continue;
    const nl = block.indexOf('\n');
    const kind = (nl < 0 ? block : block.slice(0, nl)).trim() || 'native';
    const body = nl < 0 ? '' : block.slice(nl + 1);
    const firstLine = (body.split('\n')[0] || '').trim();
    if (queueCrash({ kind, message: firstLine || kind, stack: body, platform })) queued++;
  }
  return queued;
}
