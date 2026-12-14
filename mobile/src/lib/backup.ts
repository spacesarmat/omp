// Settings backup (phone): collect → file → validate → apply. Pure: only localStorage and the sanitizers of the
// stores themselves. Format v1: { format: 'omp-backup', v: 1, omp, at, data: { <tsp.* key>: value } }.
// Only the ALLOWLIST below is ever written to a file or restored; anything else in a file is ignored.
// Never in a copy: tracker passwords/cookies and Jackett/Prowlarr API keys (Android encrypted storage, not
// localStorage; a copy keeps the indexer address and «key set» only), the error log
// (tsp.log) and caches/derived state (see NOT_BACKED_UP).
import { t, tp } from '../../../src/i18n';
import { isObject } from '../../../src/store/storage';
import { sanitizeServers } from '../../../src/store/servers';
import { sanitizeSettings } from '../../../src/store/settings';
import { sanitizeFavorites } from '../../../src/store/favorites';
import { sanitizeTrackPrefs } from '../../../src/store/trackPrefs';
import { sanitizeSourcePrefs } from '../../../src/sources/store';
import { sanitizeIndexers } from '../../../src/sources/indexerStore';
import { sanitizeFlare } from '../../../src/sources/flareStore';
import { sanitizeFilters } from '../../../src/sources/filters';
import { sanitizeDiscoverQuery } from '../../../src/catalog/discoverQuery';
import { cleanDiscoverView } from '../screens/catalog/discoverCols';
import { sanitizeSubs } from '../../../src/monitor/subs';
import { sanitizeMonitorSettings } from '../../../src/monitor/settings';
import { sanitizeTvs } from '../tv/tvStore';
import { sanitizeManual } from '../tv/power/manual';
import { sanitizeProfiles } from '../tv/power/irProfile';
import { sanitizeNet } from '../tv/power/netStore';
import { sanitizeTouchpad } from '../tv/touchpad';
import { sanitizeSupportState } from '../donate';
import { APP_VERSION } from '../../../src/version';
import { logDate } from '../../../src/lib/log';

export const BACKUP_FORMAT = 'omp-backup';
export const BACKUP_VERSION = 1;
/** Entry caps on restore, only where the store code is quadratic (dedupe by scan). Linear collections (playlists,
 *  track choices) are bounded by the size cap alone. Never applied when saving. */
export const BACKUP_MAX_ITEMS: { [key: string]: number } = { 'tsp.servers': 100, 'tsp.tvs': 100, 'tsp.subs': 1000, 'tsp.sources': 500 };
/** localStorage of the WebView holds about 5 MB per origin, so any copy this app wrote fits. */
export const BACKUP_MAX_BYTES = 5 * 1024 * 1024;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  v: number;
  omp: string;
  /** ISO date of the copy. */
  at: string;
  data: { [key: string]: unknown };
}

/** Returns the cleaned value or undefined when the value is not usable (the key is then skipped). */
type Clean = (v: unknown) => unknown;

function tooMany(key: string, v: unknown): boolean {
  const max = BACKUP_MAX_ITEMS[key];
  if (max === undefined) return false;
  if (Array.isArray(v)) return v.length > max;
  return isObject(v) && Object.keys(v).length > max;
}

/** A non-empty list that cleans down to nothing is garbage, not "the user has none". */
function cleanList(raw: unknown, cleaned: unknown[]): unknown[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  if (raw.length > 0 && cleaned.length === 0) return undefined;
  return cleaned;
}

function cleanMap(raw: unknown, cleaned: { [k: string]: unknown }): { [k: string]: unknown } | undefined {
  if (!isObject(raw)) return undefined;
  if (Object.keys(raw).length > 0 && Object.keys(cleaned).length === 0) return undefined;
  return cleaned;
}

function cleanServers(v: unknown): unknown {
  const list = sanitizeServers(v)
    .filter((s) => /^https?:\/\/\S+$/i.test(s.url))
    .map((s) => {
      const o: { id: string; name: string; url: string; user?: string; password?: string } = { id: s.id, name: s.name, url: s.url };
      if (typeof s.user === 'string' && s.user) o.user = s.user;
      if (typeof s.password === 'string' && s.password) o.password = s.password;
      return o;
    })
    .filter((s, i, a) => a.findIndex((x) => x.id === s.id || x.url === s.url) === i);
  return cleanList(v, list);
}

const ART_KEY = /^tv:\d+(?::s\d+)?$/;

/** Chosen posters: only `tv:<id>` / `tv:<id>:s<n>` pointing at an http(s) image, at most 200. */
function cleanCatalogArt(v: unknown): { [k: string]: unknown } | undefined {
  if (!isObject(v)) return undefined;
  const out: { [k: string]: string } = {};
  Object.keys(v).forEach((k) => {
    if (Object.keys(out).length >= 200) return;
    const u = v[k];
    if (ART_KEY.test(k) && typeof u === 'string' && /^https?:\/\/\S+$/i.test(u) && u.length <= 500) out[k] = u;
  });
  return cleanMap(v, out);
}

function cleanObject(sanitize: (v: unknown) => unknown): Clean {
  return (v) => (isObject(v) ? sanitize(v) : undefined);
}

const cleanActive: Clean = (v) => (v === null || typeof v === 'string' ? v : undefined);

export interface BackupKey {
  key: string;
  clean: Clean;
}

/** Everything a copy may contain. Order is the order in the file. */
export const BACKUP_KEYS: BackupKey[] = [
  { key: 'tsp.servers', clean: cleanServers },
  { key: 'tsp.activeServer', clean: cleanActive },
  { key: 'tsp.tvs', clean: (v) => cleanList(v, sanitizeTvs(v)) },
  { key: 'tsp.wolManual', clean: (v) => cleanList(v, sanitizeManual(v)) },
  { key: 'tsp.irProfiles', clean: (v) => cleanList(v, sanitizeProfiles(v)) },
  { key: 'tsp.netTvs', clean: (v) => cleanList(v, sanitizeNet(v)) },
  { key: 'tsp.activeTv', clean: cleanActive },
  { key: 'tsp.subs', clean: (v) => cleanList(v, sanitizeSubs(v)) },
  { key: 'tsp.monitor', clean: cleanObject(sanitizeMonitorSettings) },
  { key: 'tsp.sources', clean: (v) => cleanMap(v, sanitizeSourcePrefs(v)) },
  // Jackett / Prowlarr connections: address + «key set» only (the key lives in Android encrypted storage)
  { key: 'tsp.indexers', clean: (v) => cleanList(v, sanitizeIndexers(v)) },
  // FlareSolverr: its address only
  { key: 'tsp.flaresolverr', clean: (v) => sanitizeFlare(v) || undefined },
  { key: 'tsp.settings', clean: cleanObject(sanitizeSettings) },
  { key: 'tsp.touchpad', clean: cleanObject(sanitizeTouchpad) },
  { key: 'tsp.localServer', clean: (v) => (isObject(v) && typeof v.autostart === 'boolean' ? { autostart: v.autostart } : undefined) },
  { key: 'tsp.playlists', clean: (v) => cleanList(v, sanitizeFavorites(v)) },
  { key: 'tsp.trackPrefs', clean: (v) => cleanMap(v, sanitizeTrackPrefs(v)) },
  // audio and subtitles remembered per series or title
  { key: 'tsp.titleTracks', clean: (v) => cleanMap(v, sanitizeTrackPrefs(v)) },
  // «Каталог»: the «Мои / Обзор» switch and the «Обзор» view (large, medium, list, plain list)
  { key: 'tsp.catalogMode', clean: (v) => (v === 'mine' || v === 'discover' ? v : undefined) },
  // a poster picked on a series or season card (`tv:21`, `tv:21:s2` → image URL)
  { key: 'tsp.catalogArt', clean: cleanCatalogArt },
  { key: 'tsp.discoverCols', clean: (v) => cleanDiscoverView(v) },
  // «Обзор»: the sort and the filters
  { key: 'tsp.discoverQuery', clean: (v) => (isObject(v) ? sanitizeDiscoverQuery(v) : undefined) },
  // «Добавить»: the search filters; «Подписки»: the sort (SUBS_SORTS); the torrent screen: «не открывать»
  { key: 'tsp.searchFilters', clean: (v) => (isObject(v) ? sanitizeFilters(v) : undefined) },
  { key: 'tsp.subsSort', clean: (v) => (v === 'added' || v === 'fresh' || v === 'name' || v === 'quality' || v === 'stale' ? v : undefined) },
  { key: 'tsp.ui.skipOpen', clean: (v) => (typeof v === 'boolean' ? v : undefined) },
  // support code applied: only its end time (not a secret), so a restored phone does not ask for support again
  { key: 'tsp.support', clean: (v) => sanitizeSupportState(v) || undefined },
];

/** Known keys that a copy deliberately leaves out (documentation + tested: none of them is in BACKUP_KEYS). */
export const NOT_BACKED_UP: string[] = [
  'tsp.calView', // «Календарь»: list or month, per device
  'tsp.recentQueries', // last source searches: per device
  'tsp.wifiServers', // which TorrServer this phone uses on a Wi-Fi: per device, not the TV
  'tsp.log', // error log: personal, per device
  'tsp.logTag', // salt behind the short server tags in the log: per device, it must not travel with a copy
  'tsp.addressInput', // keypad or system keyboard for the server address: per device
  'tsp.newsFeed', // cache of the release feed
  'tsp.torrents', // cache of the server's list
  'tsp.torrentsAt',
  'tsp.posterTried',
  'tsp.progress', // viewing progress: lives on TorrServer
  'tsp.finishSeen', // when this device first saw a shared finish: per device
  'tsp.subHold', // subscriptions paused by hand on this phone
  'tsp.subChecks', // times a manual check ran: rebuilt by the next checks
  'tsp.subLastCheck', // what the last manual check said: a day old and it is history, rebuilt by the next one
  'tsp.subsReportQueue', // notices billing has not taken yet: they belong to this device's session, not to the other one
  'tsp.subsReportState', // the last delivery attempt, shown on the account screen
  'tsp.subBest', // best release seen by a quality subscription: rebuilt by the next check
  'tsp.nowSkipMarks', // always skip recap and credits from the phone remote
  'tsp.remoteMode', // buttons or touchpad: per device
  'tsp.historyHide', // phone: shows hidden from continue and history on this device
  'tsp.linkSpeed', // last measured download speed: rebuilt while watching
  'tsp.update', // update-check state
  'tsp.localServer.skipPin', // skipped TorrServer pin offer: per device, like tsp.update
  'tsp.seenVersion', // «Что нового» was shown
  'tsp.subsSeen', // what monitoring has already seen: rebuilt on the first run
  'tsp.subsPaused', // subscriptions paused by the free cap at the last check: rebuilt on the next one
  'tsp.monitorFound',
  'tsp.monitorLast',
  'tsp.monitorEpisodeCursor',
  'tsp.betterChecked', // when each film was last searched for a better release: rebuilt by the next runs
  'tsp.monitorNotifyAsked',
  'tsp.monitorNotifyHint',
  'tsp.sourcesTransfer', // state of the last handover to the TV
  'tsp.sourcesTransferLogins', // TV: which sites' logins came from the phone
  'tsp.sourceMirrors', // the mirror of a site that answered last: per device
  'tsp.sourcesSent',
  'tsp.indexerScan', // when Jackett/Prowlarr was last searched for on the LAN: per device
  'tsp.torznabHosts', // which Torznab hosts this device has seen: per device
  'tsp.faqDevice', // FAQ device filter: per device
  'tsp.faqVotes', // useful / not useful marks: per device
  'tsp.flareScan', // when FlareSolverr was last searched for on the LAN: per device
  'tsp.firstRun', // when this install was first used: per device
  'tsp.adsConfig', // cache of the catalog ads config from the billing server
  'tsp.yandexCaps', // how many Yandex impressions this install already showed today: per device, rebuilt as ads show
  'tsp.donateCard', // the «Поддержать» card was closed
  'tsp.tmdbCache', // «Обзор»: cache of TMDB answers
  'tsp.liveSeeds', // live seeder counts: a ten-minute cache, per device
  'tsp.tvWant', // TV «Хочу посмотреть»: lives on the TV only (a later version hands it to the phone)
  'tsp.tvDiscoverQuery', // TV «Обзор»: sort and filters of the TV, never on the phone
  'tsp.seriesTmdb', // series → TMDB show matches (a week)
  'tsp.movieTmdb', // film → TMDB title (the name a «Мои» tile shows instead of the release file)
  'tsp.epNames', // episode → TMDB titles, in the language they were read
  'tsp.subTmdb', // subscription → TMDB show matches (a week)
  'tsp.categoryAuto', // categories OMP set itself at an add (the automatic check may correct only those)
  'tsp.sourcePause', // background requests to a site paused after its code page: per device, an hour
  'tsp.tvSearchService', // the TV search switch: it runs this phone's own server, per device
  'tsp.phoneLink', // TV: the address and token of the phone that serves its search, per device
  'tsp.billingDevice', // paid Jackett: install id, per device
  'tsp.billingSession', // paid Jackett: device access token (refresh token in the Keystore), never in a copy
  'tsp.billingNotice', // paid Jackett: «устройство отключено» after the server dropped this binding, per device
  'tsp.billingAccountSeen', // the last OMP account answer for the Settings row, per device
  'tsp.billingAccess', // OMP subscription state from /v1/me (the monitoring cap), per session
  'tsp.billingPendingCode', // paid Jackett: code from omp:// deep link, per device
  'tsp.billingOrigin', // paid Jackett: last public/LAN origin of apps before the LAN fallback was removed; never copied
  'tsp.billingLegacySync', // same login after a legacy token upgrade: this binding only, never copied
];

function readRaw(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch (e) {
    return undefined;
  }
}

/** Keys whose sanitizer fills defaults: a partial file is merged over the current values. */
const MERGED = ["tsp.settings", "tsp.touchpad", "tsp.monitor"];

function ids(list: unknown, field: string): string[] {
  return Array.isArray(list) ? list.filter(isObject).map((x) => String((x as Record<string, unknown>)[field])) : [];
}

/** Active ids must point at something that exists afterwards: in the copy, or (when the copy brings no list) in the phone. */
function crossCheck(data: { [key: string]: unknown }, merge: boolean): void {
  const pairs: [string, string, string][] = [
    ["tsp.servers", "tsp.activeServer", "id"],
    ["tsp.tvs", "tsp.activeTv", "ip"],
  ];
  pairs.forEach((p) => {
    const hasList = p[0] in data;
    if (!hasList && !(p[1] in data)) return;
    const list = hasList ? data[p[0]] : merge ? readRaw(p[0]) : undefined;
    const known = ids(list, p[2]);
    let id = p[1] in data ? data[p[1]] : merge ? readRaw(p[1]) : null;
    if (typeof id !== "string" || known.indexOf(id) < 0) id = null;
    if (p[1] in data || (hasList && merge)) data[p[1]] = id;
  });
}

function cleanData(src: { [key: string]: unknown }, merge: boolean): { [key: string]: unknown } {
  const data: { [key: string]: unknown } = {};
  BACKUP_KEYS.forEach((k) => {
    if (!Object.prototype.hasOwnProperty.call(src, k.key)) return;
    let raw = src[k.key];
    if (merge && MERGED.indexOf(k.key) >= 0 && isObject(raw)) {
      const cur = readRaw(k.key);
      raw = Object.assign({}, isObject(cur) ? cur : {}, raw);
    }
    const v = k.clean(raw);
    if (v !== undefined) data[k.key] = v;
  });
  crossCheck(data, merge);
  return data;
}

/** The copy of what is in localStorage right now (allowlist only, every value through its sanitizer). */
export function collectBackup(now: number): BackupFile {
  const src: { [key: string]: unknown } = {};
  BACKUP_KEYS.forEach((k) => {
    const v = readRaw(k.key);
    if (v !== undefined) src[k.key] = v;
  });
  return { format: BACKUP_FORMAT, v: BACKUP_VERSION, omp: APP_VERSION, at: new Date(now).toISOString(), data: cleanData(src, false) };
}

export function serializeBackup(b: BackupFile): string {
  return JSON.stringify(b, null, 2);
}

/** «omp-копия-2026-10-03.json» / «omp-backup-2026-10-03.json» */
export function backupFileName(now: number): string {
  return t('backup.fileName', { date: logDate(now) });
}

export type ParseResult = { ok: true; backup: BackupFile } | { ok: false; error: string };
export const errTooBig = () => t('backup.errTooBig');
export const errNotJson = () => t('backup.errNotJson');
export const errFormat = () => t('backup.errFormat');
export const errVersionNew = () => t('backup.errVersionNew');
export const errVersion = () => t('backup.errVersion');
export const errTooMany = () => t('backup.errTooMany');
export const errEmpty = () => t('backup.errEmpty');


/** Validates a file's text; the returned backup holds only allowlisted, sanitized keys. */
export function parseBackup(text: string): ParseResult {
  if (text.length > BACKUP_MAX_BYTES) return { ok: false, error: errTooBig() };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: errNotJson() };
  }
  if (!isObject(v) || v.format !== BACKUP_FORMAT || !isObject(v.data)) return { ok: false, error: errFormat() };
  if (typeof v.v !== 'number' || !Number.isInteger(v.v) || v.v < 1) return { ok: false, error: errVersion() };
  if (v.v > BACKUP_VERSION) return { ok: false, error: errVersionNew() };
  const raw = v.data as { [key: string]: unknown };
  if (BACKUP_KEYS.some((k) => Object.prototype.hasOwnProperty.call(raw, k.key) && tooMany(k.key, raw[k.key]))) {
    return { ok: false, error: errTooMany() };
  }
  const data = cleanData(raw, true);
  if (Object.keys(data).length === 0) return { ok: false, error: errEmpty() };
  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      v: v.v,
      omp: typeof v.omp === 'string' ? v.omp.slice(0, 32) : '',
      at: typeof v.at === 'string' ? v.at.slice(0, 40) : '',
      data,
    },
  };
}

/** Replaces the allowlisted keys that the copy has; the rest of localStorage stays. All or nothing: when a write
 *  fails the old values are put back and the error is rethrown. */
export function applyBackup(b: BackupFile): void {
  const data = cleanData(b.data, true);
  const keys = Object.keys(data);
  const old: { [key: string]: string | null } = {};
  keys.forEach((key) => {
    old[key] = localStorage.getItem(key);
  });
  try {
    keys.forEach((key) => {
      localStorage.setItem(key, JSON.stringify(data[key]));
    });
  } catch (e) {
    keys.forEach((key) => {
      try {
        if (old[key] === null) localStorage.removeItem(key);
        else localStorage.setItem(key, old[key] as string);
      } catch (e2) {
        // nothing more can be done for this key
      }
    });
    throw e;
  }
}

export interface BackupSummary {
  servers: string[];
  tvs: string[];
  subs: number;
  sources: number;
  /** Jackett / Prowlarr connections. */
  indexers: number;
  playlists: number;
  tracks: number;
  /** A TorrServer password is in the file. */
  hasPassword: boolean;
  /** TV pairing keys/tokens are in the file. */
  hasPairKeys: boolean;
  settings: boolean;
}

function arr(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v.filter(isObject) as Record<string, unknown>[]) : [];
}

export function summarizeBackup(b: BackupFile): BackupSummary {
  const servers = arr(b.data['tsp.servers']);
  const tvs = arr(b.data['tsp.tvs']);
  const sources = b.data['tsp.sources'];
  return {
    servers: servers.map((s) => String(s.name)),
    tvs: tvs.map((t) => String(t.name)),
    subs: arr(b.data['tsp.subs']).length,
    playlists: arr(b.data['tsp.playlists']).length,
    tracks: isObject(b.data['tsp.trackPrefs']) ? Object.keys(b.data['tsp.trackPrefs'] as object).length : 0,
    indexers: arr(b.data['tsp.indexers']).length,
    sources: isObject(sources) ? Object.keys(sources).length : 0,
    hasPassword: servers.some((s) => typeof s.password === 'string' && !!s.password),
    hasPairKeys: tvs.some((t) => !!t.clientKey || !!t.token),
    settings: ['tsp.settings', 'tsp.touchpad', 'tsp.monitor', 'tsp.localServer'].some((k) => k in b.data),
  };
}

function named(n: number, names: string[]): string {
  const shown = names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : '');
  return n + (shown ? ' (' + shown + ')' : '');
}

/** The lines of the confirmation screen: what the file holds. */
export function summaryLines(s: BackupSummary): string[] {
  const out: string[] = [];
  if (s.servers.length) out.push(t('backup.sumServers', { list: named(s.servers.length, s.servers) }));
  if (s.tvs.length) out.push(t('backup.sumTvs', { list: named(s.tvs.length, s.tvs) }));
  if (s.subs) out.push(tp('backup.sumSubs', s.subs));
  if (s.sources) out.push(tp('backup.sumSources', s.sources));
  if (s.indexers) out.push(t('backup.sumIndexers', { n: s.indexers }));
  if (s.playlists) out.push(t('backup.sumPlaylists', { n: s.playlists }));
  if (s.tracks) out.push(tp('backup.sumTracks', s.tracks));
  if (s.settings) out.push(t('backup.sumSettings'));
  return out;
}

/** Shown before saving and when reviewing a file. */
export function backupWarning(s?: BackupSummary): string {
  if (s && !s.hasPassword && !s.hasPairKeys) return t('backup.warnNoSecrets');
  return t('backup.warnSecrets');
}
