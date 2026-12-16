import { signal } from '@preact/signals';
import { loadJson, saveJson, isObject } from './storage';
import { fileEpisodes } from '../lib/categoryCheck';
import { parseEpisode } from '../lib/episodes';
import { torrentFiles } from '../lib/torrentName';
import { putDeviceRecords, deviceRecords } from './deviceDb';
import type { SyncRecord } from './syncMerge';
import { recordsFromProgress } from './migrateRemembered';
import type { Torrent, ViewedEntry } from '../api/types';
import type { TorrServerClient } from '../api/torrserver';

export interface Progress {
  time: number;
  duration: number;
  updated: number;
  /** The player said this stop is not a finish, even when the position is near the end. */
  open?: boolean;
}

const KEY = 'tsp.progress';
const SEEN_KEY = 'tsp.finishSeen';
export const WATCHED_RATIO = 0.9;
export const MIN_RESUME = 10;

export function sanitizeProgress(v: unknown): { [k: string]: Progress } {
  const out: { [k: string]: Progress } = {};
  if (!isObject(v)) return out;
  Object.keys(v).forEach((k) => {
    const p = v[k];
    if (isObject(p) && typeof p.time === 'number' && typeof p.duration === 'number' && typeof p.updated === 'number'
      && isFinite(p.time) && isFinite(p.duration) && isFinite(p.updated)) {
      const row: Progress = { time: p.time, duration: p.duration, updated: p.updated };
      if (p.open === true) row.open = true;
      out[k] = row;
    }
  });
  return out;
}

let local: { [k: string]: Progress } = sanitizeProgress(loadJson<unknown>(KEY, {}, isObject));
export const progressVersion = signal(0);
export const serverViewed = signal<ViewedEntry[]>([]);

const key = (hash: string, idx: number) => hash + ':' + idx;

// strictly increasing timestamps keep 'continue watching' order deterministic
let lastStamp = 0;
function stamp(): number {
  const now = Date.now();
  lastStamp = now > lastStamp ? now : lastStamp + 1;
  return lastStamp;
}

function persist() {
  saveJson(KEY, local);
  progressVersion.value++;
  const next = recordsFromProgress(local);
  const have: { [id: string]: boolean } = {};
  for (let i = 0; i < next.length; i++) have[next[i].id] = true;
  const gone = deviceRecords().filter((r) => r.kind === 'progress' && !r.deleted && !have[r.id]);
  const tombs: SyncRecord[] = [];
  const now = Date.now();
  for (let i = 0; i < gone.length; i++) {
    const at = now > gone[i].updatedAt ? now : gone[i].updatedAt + 1;
    tombs.push({ id: gone[i].id, kind: 'progress', key: gone[i].key, body: {}, updatedAt: at, deviceId: 'local', deleted: true });
  }
  putDeviceRecords(next.concat(tombs));
}

/** The local progress map, for the one-time copy out of this device. */
export function progressSnapshot(): { [k: string]: Progress } {
  return local;
}

/** A pulled progress row updates the map the screens read. Does not write the device db again. */
export function applySyncedProgress(rows: { key: string; body: { [k: string]: unknown }; updatedAt: number; deleted?: boolean }[]): void {
  let changed = false;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.deleted) {
      const prev = local[row.key];
      if (!prev || prev.updated > row.updatedAt) continue;
      delete local[row.key];
      changed = true;
      continue;
    }
    const time = typeof row.body.time === 'number' ? row.body.time : 0;
    const duration = typeof row.body.duration === 'number' ? row.body.duration : 0;
    const prev = local[row.key];
    if (prev && prev.updated > row.updatedAt) continue;
    const next: Progress = { time, duration, updated: row.updatedAt };
    if (row.body.open === true) next.open = true;
    local[row.key] = next;
    changed = true;
  }
  if (!changed) return;
  saveJson(KEY, local);
  progressVersion.value++;
}

export function reloadProgress(): void {
  local = sanitizeProgress(loadJson<unknown>(KEY, {}, isObject));
  seenFinish = null;
  progressVersion.value++;
}

export function getLocalProgress(hash: string, idx: number): Progress | null {
  return local[key(hash, idx)] || null;
}

/** When any file of `hash` was played here last (finished ones too); 0 when never. */
export function lastPlayedAt(hash: string): number {
  const head = hash + ':';
  let best = 0;
  Object.keys(local).forEach((k) => {
    if (k.indexOf(head) === 0 && (local[k].updated || 0) > best) best = local[k].updated || 0;
  });
  return best;
}

function serverEntry(hash: string, idx: number): ViewedEntry | null {
  return serverViewed.value.find((e) => e.hash === hash && e.file_index === idx) || null;
}

let seenFinish: { [id: string]: number } | null = null;

function seenFinishMap(): { [id: string]: number } {
  if (seenFinish) return seenFinish;
  const raw = loadJson<unknown>(SEEN_KEY, {}, isObject);
  const map: { [id: string]: number } = {};
  if (isObject(raw)) {
    Object.keys(raw).forEach((id) => {
      const n = raw[id];
      if (typeof n === 'number' && isFinite(n)) map[id] = n;
    });
  }
  seenFinish = map;
  return map;
}

function finishSeen(hash: string, idx: number): number {
  const map = seenFinishMap();
  const k = key(hash, idx);
  if (typeof map[k] === 'number') return map[k];
  const at = stamp();
  map[k] = at;
  saveJson(SEEN_KEY, map);
  return at;
}

/** The two sources of a file's progress, for reading copies of one episode together (src/lib/episodeProgress). */
export const progressReader = {
  local: getLocalProgress,
  server: (hash: string, idx: number) => {
    const s = serverEntry(hash, idx);
    if (!s) return null;
    const tc = typeof s.timecode === 'number' ? s.timecode : 0;
    if (tc >= 1 && tc < MIN_RESUME) return { timecode: tc, updated: finishSeen(hash, idx) };
    return { timecode: s.timecode };
  },
};

function ratio(p: Progress): number {
  return p.duration > 0 ? p.time / p.duration : 0;
}

export function isWatched(hash: string, idx: number): boolean {
  const p = getLocalProgress(hash, idx);
  if (p && p.open) return false;
  if (p && p.duration > 0) return ratio(p) >= WATCHED_RATIO;
  const s = serverEntry(hash, idx);
  const tc = s && typeof s.timecode === 'number' ? s.timecode : 0;
  // 0 is a file that was only opened. 1..MIN_RESUME-1 is a finish recorded on purpose.
  return tc >= 1 && tc < MIN_RESUME;
}

export function resumePosition(hash: string, idx: number): number {
  const p = getLocalProgress(hash, idx);
  if (p && p.open && p.time >= MIN_RESUME) return p.time;
  if (p && p.duration > 0) return ratio(p) < WATCHED_RATIO && p.time >= MIN_RESUME ? p.time : 0;
  const s = serverEntry(hash, idx);
  return s && s.timecode && s.timecode >= MIN_RESUME ? s.timecode : 0;
}

export function progressRatio(hash: string, idx: number): number {
  const p = getLocalProgress(hash, idx);
  return p ? Math.min(1, ratio(p)) : 0;
}

export function saveProgress(hash: string, idx: number, time: number, duration: number, open = false): void {
  const row: Progress = { time, duration, updated: stamp() };
  if (open) row.open = true;
  local[key(hash, idx)] = row;
  persist();
}

export function markWatched(hash: string, idx: number): void {
  saveProgress(hash, idx, 1, 1);
}

/** The files of `hash` with progress on this device. */
export function localFileIds(hash: string): number[] {
  const head = hash + ':';
  return Object.keys(local)
    .filter((k) => k.indexOf(head) === 0)
    .map((k) => +k.slice(head.length))
    .filter((n) => isFinite(n));
}

/**
 * The progress of `fromHash` copied onto the files of `toHash` (`map`: from id to id, null skipped) where it is newer
 * than what is there; the times stay. Returns how many were copied.
 */
export function carryProgress(fromHash: string, toHash: string, map: { [fromId: number]: number | null }): number {
  let n = 0;
  localFileIds(fromHash).forEach((id) => {
    const to = map[id];
    if (to === null || to === undefined) return;
    const src = local[key(fromHash, id)];
    const dst = local[key(toHash, to)];
    if (dst && (dst.updated || 0) >= (src.updated || 0)) return;
    const row: Progress = { time: src.time, duration: src.duration, updated: src.updated };
    if (src.open) row.open = true;
    local[key(toHash, to)] = row;
    n++;
  });
  if (n) persist();
  return n;
}

export function clearProgress(hash: string, idx?: number): void {
  if (idx === undefined) {
    Object.keys(local).forEach((k) => { if (k.indexOf(hash + ':') === 0) delete local[k]; });
  } else {
    delete local[key(hash, idx)];
  }
  persist();
}

let viewedGen = 0;

/** Changes whenever the server marks are reset (another server): a late write must not refill the cache then. */
export function viewedGeneration(): number {
  return viewedGen;
}

export function resetViewed(): void {
  viewedGen++;
  serverViewed.value = [];
}

export function refreshViewed(c: Pick<TorrServerClient, 'viewedList'>): Promise<void> {
  const my = viewedGen;
  return c.viewedList().then(
    (list) => { if (my === viewedGen) serverViewed.value = list; },
    () => undefined,
  );
}

export function continueWatching(list: Torrent[], limit = 10): { torrent: Torrent; fileIndex: number; progress: Progress }[] {
  const byHash: { [h: string]: Torrent } = {};
  list.forEach((t) => { byHash[t.hash] = t; });
  const entries = Object.keys(local)
    .map((k) => {
      const sep = k.lastIndexOf(':');
      return { hash: k.slice(0, sep), fileIndex: +k.slice(sep + 1), progress: local[k] };
    })
    .filter((e) => byHash[e.hash] && e.progress.time >= MIN_RESUME && (e.progress.open || ratio(e.progress) < WATCHED_RATIO))
    .sort((a, b) => b.progress.updated - a.progress.updated);
  // TorrServer keeps `file_index -> timecode` in a Go map, so /viewed returns the marks of one show in an
  // arbitrary order, and taking the first of them meant taking a random episode. Rank the marks of a show by the
  // episode its file path names - the same read the phone card builder uses, `fileEpisodes` covers «S01E05»,
  // «[05]», «- 05», «1x02» and ranges - and not by the file number: in a multi-season pack S02E01 can be file 1
  // while S01E05 is file 3. Paths come from `torrentFiles`, because a library row often has no `file_stats` and
  // the names live in `data` or in the copy this device saw. A file whose name carries no episode ranks below
  // every file that does, and equal ranks fall back to the larger file number, so the choice never depends on the
  // order the server happened to return. Local rows still come first: a server mark carries neither a timestamp
  // nor a duration, and continueCards drops a row with `updated = 0` (src/lib/phoneContinue.ts:103), so replacing
  // a local row with a server one would delete the card instead of moving it forward.
  const rankOf = (t: Torrent, idx: number, last = false): number => {
    const files = torrentFiles(t);
    let path = '';
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f && f.id === idx) {
        path = typeof f.path === 'string' ? f.path : '';
        break;
      }
    }
    const e = fileEpisodes(path);
    if (!e || !e.episodes.length) return -1;
    // `fileEpisodes` reads the season from the file name, so for «Season 1/Show - 05.mkv» it returns the episode
    // without a season; the folder season comes from parseEpisode. Without this a pack of two seasons would rank
    // S01E05 above S02E01.
    const season = e.season === null ? parseEpisode(path).season : e.season;
    // the highest number, not the last listed one: a name like «S01E02E01» keeps the order the tracker wrote
    const top = e.episodes.reduce((a, b) => (b > a ? b : a), e.episodes[0]);
    return (season === null ? 0 : season) * 1000 + (last ? top : e.episodes[0]);
  };
  const better = (a: { rank: number; fileIndex: number }, b: { rank: number; fileIndex: number }): boolean =>
    a.rank !== b.rank ? a.rank > b.rank : a.fileIndex > b.fileIndex;
  // The furthest episode this device finished. A mark of an earlier file is not a way back into the show: after
  // «mark watched» on a card built from a mark, the next-older mark of the same torrent would otherwise take its
  // place and the row would step backward. The last episode of the name counts, not only the first: a combined
  // «S01E01-E02» finishes E02 too, and a mark of that combined file is still ahead of a finished plain E01.
  // Where no name carries a number, the file order is all that tells the later file from the earlier one.
  // The furthest episode this device finished, kept in two buckets: the highest reach of the names that carry an
  // episode number, and the highest file number of the names that do not. One finished file cannot stand for the
  // other kind - a named E09 says nothing about which unnamed part file was last.
  const done: { [h: string]: { known: number; unknownIdx: number } } = {};
  Object.keys(local).forEach((k) => {
    const sep = k.lastIndexOf(':');
    const hash = k.slice(0, sep);
    const t = byHash[hash];
    const p = local[k];
    if (!t || !p || !(p.duration > 0) || p.time < 1 || p.open || ratio(p) < WATCHED_RATIO) return;
    const idx = +k.slice(sep + 1);
    const rank = rankOf(t, idx);
    const d = done[hash] || (done[hash] = { known: -1, unknownIdx: -1 });
    if (rank >= 0) {
      const reach = rankOf(t, idx, true);
      if (reach > d.known) d.known = reach;
    } else if (idx > d.unknownIdx) d.unknownIdx = idx;
  });
  const best: { [h: string]: { fileIndex: number; timecode: number; rank: number } } = {};
  serverViewed.value.forEach((e) => {
    const t = byHash[e.hash];
    if (!t) return;
    if (typeof e.timecode !== 'number' || e.timecode < MIN_RESUME) return;
    if (local[key(e.hash, e.file_index)]) return;
    const cur = best[e.hash];
    const cand = { rank: rankOf(t, e.file_index), reach: rankOf(t, e.file_index, true), fileIndex: e.file_index };
    const d = done[e.hash];
    if (d) {
      // The mark is compared with the bucket of its own kind: an episode number against the furthest finished
      // number, a name without one against the highest finished file number. Nothing finished of that kind
      // cannot hide the card.
      if (cand.rank >= 0 ? d.known >= 0 && cand.reach <= d.known : d.unknownIdx >= 0 && cand.fileIndex <= d.unknownIdx) return;
    }
    if (cur && !better(cand, cur)) return;
    best[e.hash] = { fileIndex: e.file_index, timecode: e.timecode, rank: cand.rank };
  });
  const server = Object.keys(best).map((h) => ({
    hash: h,
    fileIndex: best[h].fileIndex,
    progress: { time: best[h].timecode, duration: 0, updated: 0 },
  }));
  const all = entries.concat(server);
  const seen: { [h: string]: boolean } = {};
  const out: { torrent: Torrent; fileIndex: number; progress: Progress }[] = [];
  all.forEach((e) => {
    if (seen[e.hash] || out.length >= limit) return;
    seen[e.hash] = true;
    out.push({ torrent: byHash[e.hash], fileIndex: e.fileIndex, progress: e.progress });
  });
  return out;
}
