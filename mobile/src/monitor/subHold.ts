// Manual pause and the check log of one subscription. The free-cap pause stays in limit.ts.
import { loadJson, saveJson } from '../../../src/store/storage';

const HOLD_KEY = 'tsp.subHold';
const LOG_KEY = 'tsp.subChecks';
const LAST_KEY = 'tsp.subLastCheck';
const LOG_MAX = 8;

/** How long the outcome of a check is shown as the state of the subscription (a day, then it is history). */
export const CHECK_STATE_MS = 24 * 60 * 60 * 1000;

/** What a finished manual check told the person; the same words are shown again as the state of the row. */
export type CheckOutcome = 'found' | 'none' | 'first' | 'noanswer' | 'offline' | 'error';

interface LastRow {
  at: number;
  kind: CheckOutcome;
  n: number;
  /** The search (query + filters) this outcome belongs to; an edit makes the outcome about something else. */
  search: string;
}

const OUTCOMES: CheckOutcome[] = ['found', 'none', 'first', 'noanswer', 'offline', 'error'];

function lastMap(): { [k: string]: unknown } {
  const raw = loadJson<unknown>(LAST_KEY, {}, (v) => !!v && typeof v === 'object' && !Array.isArray(v));
  return raw && typeof raw === 'object' ? (raw as { [k: string]: unknown }) : {};
}

/**
 * Remembers the outcome of the last manual check. A toast disappears in a few seconds, and a check that was
 * started and then left behind (the person scrolled away, the screen closed) had nothing to show when they came
 * back - the row and the subscription screen read this instead. Entries older than a day are dropped here, so
 * the map does not grow with checks nobody will ever see again.
 */
export function setLastCheck(id: string, kind: CheckOutcome, at: number, n: number, search: string, now: number = Date.now()): void {
  const all = lastMap();
  Object.keys(all).forEach((k) => {
    const v = all[k] as { at?: unknown } | null;
    if (v && typeof v.at === 'number' && now - v.at <= CHECK_STATE_MS) return;
    delete all[k];
  });
  all[id] = { at: Math.round(at) || 0, kind, n: Math.max(0, Math.round(n) || 0), search: String(search || '') };
  saveJson(LAST_KEY, all);
}

/**
 * The last outcome, or null when there is none, it is older than a day, the store holds junk, or it belongs to
 * another search of the same subscription (an edit resets the seen results, so its outcome is about nothing).
 */
export function lastCheck(id: string, now: number = Date.now(), search?: string): LastRow | null {
  const all = lastMap();
  const v = Object.prototype.hasOwnProperty.call(all, id) ? all[id] : null;
  if (!v || typeof v !== 'object') return null;
  const row = v as { at?: unknown; kind?: unknown; n?: unknown; search?: unknown };
  if (typeof row.at !== 'number' || !isFinite(row.at) || row.at <= 0) return null;
  if (OUTCOMES.indexOf(row.kind as CheckOutcome) < 0) return null;
  if (now - row.at > CHECK_STATE_MS) return null;
  if (search !== undefined && String(row.search || '') !== search) return null;
  return {
    at: row.at,
    kind: row.kind as CheckOutcome,
    n: typeof row.n === 'number' && isFinite(row.n) && row.n > 0 ? Math.round(row.n) : 0,
    search: String(row.search || ''),
  };
}

interface CheckRow {
  n: number;
  at: number[];
}

function ids(key: string): string[] {
  const raw = loadJson<unknown>(key, [], Array.isArray);
  if (!Array.isArray(raw)) return [];
  return raw.filter((x) => typeof x === 'string' && x.length > 0);
}

export function isSubHeld(id: string): boolean {
  return ids(HOLD_KEY).indexOf(id) >= 0;
}

export function setSubHeld(id: string, on: boolean): void {
  const cur = ids(HOLD_KEY).filter((x) => x !== id);
  saveJson(HOLD_KEY, on ? cur.concat([id]) : cur);
}

function rowOf(v: unknown): CheckRow {
  if (Array.isArray(v)) {
    const at = v.filter((n) => typeof n === 'number' && isFinite(n)).slice(0, LOG_MAX);
    return { n: at.length, at };
  }
  if (!v || typeof v !== 'object') return { n: 0, at: [] };
  const raw = v as { n?: unknown; at?: unknown };
  const at = Array.isArray(raw.at) ? raw.at.filter((n) => typeof n === 'number' && isFinite(n)).slice(0, LOG_MAX) : [];
  const n = typeof raw.n === 'number' && isFinite(raw.n) ? Math.max(0, Math.floor(raw.n)) : at.length;
  return { n: Math.max(n, at.length), at };
}

function logs(): { [id: string]: CheckRow } {
  const raw = loadJson<unknown>(LOG_KEY, {}, (v) => !!v && typeof v === 'object' && !Array.isArray(v));
  const out: { [id: string]: CheckRow } = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.keys(raw as object).forEach((id) => {
    out[id] = rowOf((raw as { [k: string]: unknown })[id]);
  });
  return out;
}

export function checkCount(id: string): number {
  return (logs()[id] || { n: 0, at: [] }).n;
}

/** Newest checks first, at most the stored eight. The total can be higher: see checkCount. */
export function checkTimes(id: string): number[] {
  return (logs()[id] || { n: 0, at: [] }).at.slice();
}

export function rememberCheck(id: string, at: number): void {
  const all = logs();
  const prev = all[id] || { n: 0, at: [] };
  all[id] = { n: prev.n + 1, at: [at].concat(prev.at).slice(0, LOG_MAX) };
  saveJson(LOG_KEY, all);
}

export function withoutHeld<T extends { id: string }>(list: T[]): T[] {
  return list.filter((s) => !isSubHeld(s.id));
}
