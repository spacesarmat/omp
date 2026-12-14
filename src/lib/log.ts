// Error log shared by the phone and the TV bundles (Chromium 53 rules: no regex `u` flag / lookbehind,
// no AbortController, no Error subclasses). Ring buffer of LOG_MAX entries in `tsp.log`.
// Every text is scrubbed before it is stored: no URLs beyond scheme + site kind, no IPs, hashes, magnets,
// e-mails, secrets. Callers pass generic texts — never torrent titles.
import { signal } from '@preact/signals';
import { loadJson, onStorageFailure, saveJson, isObject } from '../store/storage';
import { APP_VERSION } from '../version';
import { t } from '../i18n';

export type LogLevel = 'info' | 'warn' | 'error';
export type LogArea = 'app' | 'server' | 'search' | 'monitor' | 'tv' | 'install';

export const LOG_AREAS: LogArea[] = ['app', 'server', 'search', 'monitor', 'tv', 'install'];
export const LOG_MAX = 500;
export const LOG_TEXT_MAX = 300;
export const LOG_KEY = 'tsp.log';
/** A repeat of the same level+area+text inside this window folds into the earlier entry and bumps its counter. */
export const LOG_AGG_MS = 5 * 60 * 1000;
/** The counter stops here; the entry still gets its time updated. */
export const LOG_N_MAX = 9999;
const SALT_KEY = 'tsp.logTag';

export const levelLabel = (l: LogLevel): string => t(l === 'info' ? 'log.info' : l === 'warn' ? 'log.warn' : 'log.error');
export const areaLabel = (a: LogArea): string => {
  switch (a) {
    case 'app': return t('log.areaApp');
    case 'server': return t('log.areaServer');
    case 'search': return t('log.areaSearch');
    case 'monitor': return t('log.areaMonitor');
    case 'tv': return t('log.areaTv');
    default: return t('log.areaInstall');
  }
};

export interface LogEntry {
  /** Unix ms of the first occurrence. */
  t: number;
  l: LogLevel;
  a: LogArea;
  x: string;
  /** How many times it happened (absent: once). */
  n?: number;
  /** Unix ms of the last occurrence (absent: the first one). */
  u?: number;
}

// ---- scrubbing ----

/** Source sites are not personal: their names stay in scrubbed URLs. */
const KNOWN_SITES: [string, string][] = [
  ['rutracker', 'rutracker'],
  ['rutor', 'rutor'],
  ['nnmclub', 'nnmclub'],
  ['nnm-club', 'nnmclub'],
  ['torrent.by', 'torrentby'],
  ['anidub', 'anidub'],
  ['bigfangroup', 'bigfangroup'],
  ['kinozal', 'kinozal'],
  ['rustorka', 'rustorka'],
  ['github.com', 'github'],
];

function hostKind(host: string): string {
  const h = host.toLowerCase();
  for (let i = 0; i < KNOWN_SITES.length; i++) if (h.indexOf(KNOWN_SITES[i][0]) >= 0) return KNOWN_SITES[i][1];
  return t('log.scrubServer');
}

/** A per-install secret, so a short host tag cannot be turned back into an address. */
let salt = '';

function tagSalt(): string {
  // kept in memory once chosen: when storage is full or blocked, saveJson swallows the failure, and
  // regenerating the salt per call would give one server a new tag per line and undo the folding
  if (!salt) {
    const stored = loadJson<string>(SALT_KEY, '', (v) => typeof v === 'string' && /^[0-9a-z]{8,32}$/.test(v));
    salt = stored || (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).toLowerCase();
    if (!stored) saveJson(SALT_KEY, salt);
  }
  return salt;
}

/** Four hex characters: two servers get two tags, and neither tag names its server. */
function hostTag(host: string): string {
  const s = tagSalt() + host.toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ('000' + (h & 0xffff).toString(16)).slice(-4);
}

/**
 * Where a request went, in words a reader can act on: the built-in server, a known site, or "server a1f9".
 * Never an address: `log.keepNote` promises the log holds no server addresses.
 */
export function targetLabel(url: unknown): string {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)/i.exec(String(url == null ? '' : url));
  if (!m) return t('log.address');
  const authority = m[2];
  const at = authority.lastIndexOf('@');
  const hostport = (at >= 0 ? authority.slice(at + 1) : authority).toLowerCase();
  // the port goes first: an IPv6 literal keeps its brackets until then ([::1]:8090)
  const host = hostport.replace(/:\d+$/, '').replace(/^\[/, '').replace(/\]$/, '');
  if (host === 'localhost' || host === '::1' || /^127\./.test(host)) return t('log.hostEmbedded');
  for (let i = 0; i < KNOWN_SITES.length; i++) if (host.indexOf(KNOWN_SITES[i][0]) >= 0) return KNOWN_SITES[i][1];
  return t('log.scrubServer') + ' ' + hostTag(hostport);
}

const MAGNET = /magnet:\?[^\s"'<>]*/gi;
const COOKIE_LINE = /\b(set-cookie|cookie)\s*:[^\n]*/gi;
const AUTH_TOKEN = /\b(Basic|Bearer)\s+[A-Za-z0-9+\/=._-]+/g;
const JSON_SECRET = /"(password|passwd|pass|token|cookie|api_?key|secret)"\s*:\s*"[^"]*"/gi;
// key=value or key: value. passkey / authkey are private-tracker secrets inside announce URLs.
const SECRET_COLON = /\b(passkey|authkey|auth_key|torrent_pass|private_key|password|passwd|pass|token|api_?key|apikey|secret|bb_session)\s*[=:]\s*("[^"]*"|[^\s&"',;<>]*)/gi;
// key=value only (these words are common in plain text). `session` alone misses the spelling a tracker or a
// browser log actually prints (`sessionid=`, `session_id=`), so the suffix is part of the word here.
const SECRET_EQ = /\b(login|user|username|sid|session(?:_?id)?|auth)=("[^"]*"|[^\s&"',;<>]*)/gi;
const URL_RE = /\b([a-z][a-z0-9+.-]*):\/\/([^\s\/?#"'<>)]*)[^\s"'<>)]*/gi;
const FILE_PATH = /(^|[\s"'(])\/(storage|sdcard|data|mnt|home|Users)\/[^"'\n)]*/g;
const RESOLVE_HOST = /(resolve host\s*)("[^"]*"|[^\s:,]+)/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const HASH = /\b(?:1220[0-9a-fA-F]{64}|[0-9a-fA-F]{40}(?:[0-9a-fA-F]{24})?)\b/g;
const BASE32 = /\b[A-Z2-7]{32}\b/g;
const IP6_SHORT = /\[?(?:[0-9a-fA-F]{0,4}:){1,7}:[0-9a-fA-F]{0,4}(?::[0-9a-fA-F]{1,4}){0,6}(?:%[\w.]+)?\]?(?::\d{1,5})?/g;
const IP6_FULL = /\[?\b(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}\b\]?(?::\d{1,5})?/g;
const IP = /\b(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}(:\d{1,5})?\b/g;
const LOCAL_HOST = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:local|lan|home|internal|localdomain)\b(?::\d{1,5})?/gi;
const HOST_PORT = /\b[a-z][a-z0-9-]*(?:(?:\.[a-z0-9-]+)+:\d{3,5}|:\d{4,5})\b/gi;
// Java: "host/192.168.1.5"
const HOST_SLASH_IP = /\b[a-z][a-z0-9-]*(?=\/(?:\d{1,3}\.){3}\d{1,3})/gi;
const CODE_EXT = /\.(js|ts|tsx|jsx|kt|java|json|css|html|map)(:\d+)?$/i;
const QUERY = /\?[^\s"'<>]*=[^\s"'<>]*/g;

/** Removes everything personal from a text and caps its length. */
export function scrub(text: string): string {
  let s = String(text == null ? '' : text);
  s = s.replace(MAGNET, 'magnet');
  s = s.replace(COOKIE_LINE, '$1: ***');
  s = s.replace(AUTH_TOKEN, '$1 ***');
  s = s.replace(JSON_SECRET, '"$1":"***"');
  s = s.replace(SECRET_COLON, '$1=***');
  s = s.replace(SECRET_EQ, '$1=***');
  s = s.replace(URL_RE, (_m, scheme: string, host: string) => {
    const at = host.lastIndexOf('@');
    return scheme.toLowerCase() + '://' + hostKind(at >= 0 ? host.slice(at + 1) : host);
  });
  s = s.replace(FILE_PATH, (_m, pre: string) => pre + t('log.scrubFile'));
  s = s.replace(RESOLVE_HOST, (_m, pre: string) => pre + '"' + t('log.scrubServer') + '"');
  s = s.replace(EMAIL, 'e-mail');
  s = s.replace(HASH, 'hash');
  s = s.replace(BASE32, 'hash');
  s = s.replace(IP6_FULL, 'IP');
  s = s.replace(IP6_SHORT, 'IP');
  s = s.replace(LOCAL_HOST, (m) => hostKind(m));
  s = s.replace(HOST_PORT, (m) => (CODE_EXT.test(m) || /^[0-9.]+:/.test(m) ? m : hostKind(m)));
  s = s.replace(HOST_SLASH_IP, t('log.scrubServer'));
  s = s.replace(IP, 'IP');
  s = s.replace(QUERY, '?…');
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > LOG_TEXT_MAX) s = s.slice(0, LOG_TEXT_MAX - 1) + '…';
  return s;
}

// ---- storage ----

function isLevel(v: unknown): v is LogLevel {
  return v === 'info' || v === 'warn' || v === 'error';
}

function isArea(v: unknown): v is LogArea {
  return LOG_AREAS.indexOf(v as LogArea) >= 0;
}

/** Well-formed entries only (texts are scrubbed again), repeats folded, last LOG_MAX. */
export function sanitizeLog(raw: unknown): LogEntry[] {
  const out: LogEntry[] = [];
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < raw.length; i++) {
    const e = raw[i];
    if (!isObject(e)) continue;
    if (typeof e.t !== 'number' || !isFinite(e.t) || e.t <= 0 || !isLevel(e.l) || !isArea(e.a) || typeof e.x !== 'string') continue;
    const x = scrub(e.x);
    let n: number | undefined;
    if (typeof e.n === 'number' && isFinite(e.n) && e.n > 1) n = Math.min(LOG_N_MAX, Math.floor(e.n));
    let u: number | undefined;
    if (typeof e.u === 'number' && isFinite(e.u) && e.u > e.t) u = e.u;
    const entry: LogEntry = { t: e.t, l: e.l, a: e.a, x };
    if (n !== undefined) entry.n = n;
    if (u !== undefined) entry.u = u;
    out.push(entry);
  }
  return foldList(out);
}

/** True when two entries are the same event. */
function sameEntry(p: LogEntry, e: LogEntry): boolean {
  return p.l === e.l && p.a === e.a && p.x === e.x;
}

/**
 * Folds [e] into an identical entry that is still inside the window. Counts add up (an entry without a
 * count is one occurrence), the first time stays, the last one moves forward. False when [e] has to
 * become its own line.
 */
function foldInto(list: LogEntry[], e: LogEntry, windowMs: number): boolean {
  const end = e.u && e.u > e.t ? e.u : e.t;
  // rows are ordered by their FIRST occurrence, while a folded row keeps a late last occurrence: so the
  // walk cannot stop on an old row that is out of the window, it goes through the whole ring and skips
  // what cannot match. A ring busy with other areas repeats one failure hundreds of rows apart.
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if (!sameEntry(p, e)) continue;
    // the gap is measured to the START of the incoming run: a run that itself lasts longer than the
    // window is still continuous with what came before it and must not stay a second row
    if (e.t - (p.u || p.t) > windowMs) continue;
    p.n = Math.min(LOG_N_MAX, (p.n || 1) + (e.n || 1));
    if (end > (p.u || p.t)) p.u = end;
    if (e.t < p.t) p.t = e.t;
    return true;
  }
  return false;
}

/**
 * A row that lies completely inside the run of another row of the same event is a stale fragment of it:
 * one page already folded that occurrence into the earlier row while the other page still carries it on
 * its own, and keeping both counts one failure twice. A row that starts inside the other run but keeps
 * going past it is not a fragment - its later occurrences stay and are joined by foldList.
 */
function dropFragments(list: LogEntry[]): LogEntry[] {
  const runs: { [k: string]: LogEntry[] } = {};
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.u || e.u <= e.t) continue;
    const k = e.l + '|' + e.a + '|' + e.x;
    if (!runs[k]) runs[k] = [];
    runs[k].push(e);
  }
  const out: LogEntry[] = [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    const group = runs[e.l + '|' + e.a + '|' + e.x];
    let stale = false;
    if (group) {
      const end = e.u && e.u > e.t ? e.u : e.t;
      for (let j = 0; j < group.length; j++) {
        const r = group[j];
        if (r === e || r.u === undefined) continue;
        if (e.t > r.t && e.t <= r.u && end <= r.u) {
          stale = true;
          break;
        }
      }
    }
    if (!stale) out.push(e);
  }
  return out;
}

/** Folds a chronological list and trims it to the ring. */
function foldList(list: LogEntry[]): LogEntry[] {
  const out: LogEntry[] = [];
  for (let i = 0; i < list.length; i++) {
    if (!foldInto(out, list[i], LOG_AGG_MS)) out.push(list[i]);
  }
  return out.length > LOG_MAX ? out.slice(out.length - LOG_MAX) : out;
}

function readStored(): LogEntry[] {
  return sanitizeLog(loadJson<unknown>(LOG_KEY, [], Array.isArray));
}

/** Union by (time, level, area, text), oldest first, repeats folded, the newest LOG_MAX. Stable without relying on Array.sort. */
export function mergeEntries(a: LogEntry[], b: LogEntry[]): LogEntry[] {
  const at: { [k: string]: number } = {};
  const all: { e: LogEntry; i: number }[] = [];
  a.concat(b).forEach((e) => {
    const k = e.t + '|' + e.l + '|' + e.a + '|' + e.x;
    const seenAt = at[k];
    if (seenAt !== undefined) {
      // the same key (time, level, area, text) is one and the same event that both pages already hold -
      // flushLog and reloadLog run over it again and again, so counts must not add up here
      const p = all[seenAt].e;
      p.n = Math.max(p.n || 1, e.n || 1);
      const last = e.u || e.t;
      if (!p.u || last > p.u) p.u = last;
      return;
    }
    at[k] = all.length;
    all.push({ e, i: all.length });
  });
  all.sort((p, q) => p.e.t - q.e.t || p.i - q.i);
  return foldList(dropFragments(all.map((p) => p.e)));
}

let entries: LogEntry[] = sanitizeLog(loadJson<unknown>(LOG_KEY, [], Array.isArray));

/** Bumps on every change, so screens can re-read the log. */
export const logVersion = signal(0);

let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** Writes the log to storage now (also called when the page is hidden). */
export function flushLog(): void {
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  // the background monitor page and the app share the key: merge what the other one wrote
  entries = mergeEntries(readStored(), entries);
  saveJson(LOG_KEY, entries);
}

function scheduleSave(): void {
  if (saveTimer !== null) return;
  saveTimer = setTimeout(flushLog, 1000);
}

/** Appends an entry; never throws. Text must be generic (no torrent titles). */
export function log(level: LogLevel, area: LogArea, text: string): void {
  try {
    if (!isLevel(level) || !isArea(area)) return;
    const x = scrub(text);
    const now = Date.now();
    const entry: LogEntry = { t: now, l: level, a: area, x };
    // a failure repeating every poll folds into one counted line instead of flooding the buffer
    if (foldInto(entries, entry, LOG_AGG_MS)) {
      logVersion.value = logVersion.value + 1;
      scheduleSave();
      return;
    }
    entries.push(entry);
    if (entries.length > LOG_MAX) entries = entries.slice(entries.length - LOG_MAX);
    logVersion.value = logVersion.value + 1;
    scheduleSave();
  } catch (e) {
    /* logging must never break the app */
  }
}

/** Oldest first. */
export function logEntries(): LogEntry[] {
  return entries.slice();
}

export function clearLog(): void {
  entries = [];
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  saveJson(LOG_KEY, entries);
  logVersion.value = logVersion.value + 1;
}

/** Picks up entries another page wrote (the background monitor), keeping the unsaved ones of this page. */
export function reloadLog(): void {
  entries = mergeEntries(readStored(), entries);
  logVersion.value = logVersion.value + 1;
}

// ---- device info ----

export interface LogInfo {
  version: string;
  platform: string;
  android?: string;
  model?: string;
  webview?: string;
}

/** Android version, model and WebView major from a user agent. */
export function parseUserAgent(ua: string): { android?: string; model?: string; webview?: string } {
  const out: { android?: string; model?: string; webview?: string } = {};
  const a = /Android (\d+(?:\.\d+)*)/.exec(ua);
  if (a) out.android = a[1];
  const m = /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(ua);
  if (m && m[1].trim() && m[1].trim() !== 'K') out.model = m[1].trim();
  const w = /Chrome\/(\d+)/.exec(ua);
  if (w) out.webview = w[1];
  return out;
}

export function currentLogInfo(platform: string): LogInfo {
  let ua = '';
  try {
    ua = navigator.userAgent || '';
  } catch (e) {
    /* no navigator */
  }
  const info: LogInfo = { version: APP_VERSION, platform };
  const p = parseUserAgent(ua);
  if (p.android) info.android = p.android;
  if (p.model) info.model = p.model;
  if (p.webview) info.webview = p.webview;
  return info;
}

// ---- formatting ----

function two(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

export function logDate(t: number): string {
  const d = new Date(t);
  return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
}

export function logTime(t: number): string {
  const d = new Date(t);
  return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
}

function infoLines(info: LogInfo): string[] {
  const lines = ['OMP: ' + info.version, t('log.platform') + ': ' + info.platform];
  if (info.android) lines.push('Android: ' + info.android);
  if (info.model) lines.push(t('log.model') + ': ' + info.model);
  if (info.webview) lines.push('WebView: ' + info.webview);
  return lines;
}

/** How many times this line happened, when it is more than once. */
export function repeatSuffix(e: LogEntry): string {
  return e.n && e.n > 1 ? ' (x' + e.n + ')' : '';
}

/** When the event last happened: its own time, or the end of the folded run. */
export function lastSeen(e: LogEntry): number {
  return e.u && e.u > e.t ? e.u : e.t;
}

/**
 * The [n] freshest entries, newest first. A folded row keeps the place of its first occurrence in the
 * ring, so cutting by position would drop exactly the failure that is still going on.
 */
export function recentEntries(list: LogEntry[], n: number): LogEntry[] {
  const pairs: { e: LogEntry; i: number }[] = [];
  for (let i = 0; i < list.length; i++) pairs.push({ e: list[i], i });
  pairs.sort((a, b) => lastSeen(a.e) - lastSeen(b.e) || a.i - b.i);
  const tail = pairs.slice(pairs.length > n ? pairs.length - n : 0);
  const out: LogEntry[] = [];
  for (let i = tail.length - 1; i >= 0; i--) out.push(tail[i].e);
  return out;
}

function entryLine(e: LogEntry): string {
  return logDate(e.t) + ' ' + logTime(e.t) + ' ' + levelLabel(e.l) + ' ' + areaLabel(e.a) + ': ' + e.x + repeatSuffix(e);
}

function shortStamp(t: number): string {
  const d = new Date(t);
  return two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
}

/** MM-DD HH:MM (to HH:MM of the last occurrence when it repeated on the same day). */
export function reportLine(e: LogEntry): string {
  let span = '';
  if (e.u && e.u > e.t) {
    const a = new Date(e.t);
    const b = new Date(e.u);
    span = a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
      ? '-' + two(b.getHours()) + ':' + two(b.getMinutes())
      : '-' + shortStamp(e.u);
  }
  return shortStamp(e.t) + span + ' ' + e.l + ' ' + e.a + ' ' + e.x + repeatSuffix(e);
}

/** Plain text of the whole log (oldest first) with a header. */
export function formatLog(info: LogInfo, list?: LogEntry[]): string {
  const src = list || entries;
  return infoLines(info).concat([t('log.records') + ': ' + src.length, '']).concat(src.map(entryLine)).join('\n') + '\n';
}

// ---- GitHub report ----

export const ISSUE_URL = 'https://github.com/spacesarmat/omp/issues/new';
export const ISSUE_URL_MAX = 6000;
export const ISSUE_LINES = 30;
export const logCopiedNote = () => t('log.copied');
export const logNotCopiedNote = () => t('log.notCopied');

/** New-issue URL: title, body with the device and the last error lines when they fit (else a note). */
export function githubIssueUrl(info: LogInfo, copied = true, list?: LogEntry[]): string {
  const src = list || entries;
  const errors = recentEntries(src.filter((e) => e.l === 'error'), ISSUE_LINES).reverse();
  const head = infoLines(info).map((l) => '- ' + l).join('\n') + '\n\n**' + t('log.issueWhat') + '**\n' + t('log.issueDescribe') + '\n';
  const prefix = ISSUE_URL + '?title=' + encodeURIComponent(t('log.issueTitle', { version: info.version })) + '&body=';
  for (let n = errors.length; n >= 0; n--) {
    let body = head;
    if (n > 0) body += '\n**' + t('log.issueLastErrors') + '**\n```\n' + errors.slice(errors.length - n).map(entryLine).join('\n') + '\n```\n';
    if (n < errors.length || n === 0) body += '\n' + (copied ? logCopiedNote() : logNotCopiedNote()) + '\n';
    const url = prefix + encodeURIComponent(body);
    if (url.length <= ISSUE_URL_MAX || n === 0) return url;
  }
  return prefix;
}

// ---- hooks ----

/** File name, no directories or query. */
export function baseName(path: string): string {
  const p = String(path || '').split(/[?#]/)[0];
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return p.slice(i + 1);
}

let hooked = false;

/** window error / unhandledrejection -> log (message and source file name only); once per page. */
export function installErrorHooks(): void {
  if (hooked || typeof window === 'undefined') return;
  hooked = true;
  window.addEventListener('error', (ev: ErrorEvent) => {
    const file = ev && ev.filename ? baseName(ev.filename) : '';
    log('error', 'app', t('log.windowError', { msg: ev && ev.message ? ev.message : t('log.unknownError') }) + (file ? ' (' + file + ')' : ''));
  });
  window.addEventListener('unhandledrejection', (ev: PromiseRejectionEvent) => {
    const reason = ev ? (ev.reason as unknown) : null;
    const msg =
      reason && typeof (reason as { message?: unknown }).message === 'string'
        ? (reason as { message: string }).message
        : typeof reason === 'string'
          ? reason
          : t('log.noDescription');
    log('error', 'app', t('log.unhandled', { msg }));
  });
  window.addEventListener('pagehide', flushLog);
  installStorageWarnings();
}

let reporting = false;
let warningsInstalled = false;

/**
 * A refused write used to be invisible: the app kept working from memory and the data was gone after a restart,
 * with nothing in the log to explain it. One warn line names the keys. The log itself writes through saveJson,
 * so a re-entrancy flag keeps that from looping. Called by the app hooks and by the background page (its own JS
 * context, where a failure during a scheduled check would otherwise never be seen).
 */
export function installStorageWarnings(): void {
  if (warningsInstalled) return;
  warningsInstalled = true;
  onStorageFailure((keys) => {
    if (reporting) return;
    reporting = true;
    try {
      log('warn', 'app', t('log.storageFailed', { keys: keys.join(', ') }));
    } finally {
      reporting = false;
    }
  });
}

/** First log line of a run. */
export function logStart(platform: string): void {
  const i = currentLogInfo(platform);
  log('info', 'app', t('log.start', { version: i.version }) + ' · ' + platform + (i.android ? ' · Android ' + i.android : '') + (i.webview ? ' · WebView ' + i.webview : ''));
}
