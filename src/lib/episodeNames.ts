// The torrent screen's TMDB episode names: the show of a series torrent is matched once per torrent (in memory),
// its seasons are read through the cached, language-aware catalog client. Every failure means «no names»: the screen
// then shows what it showed before.
import type { Torrent } from '../api/types';
import type { CatalogCard, Episode, SeasonDetails } from '../catalog/tmdb';
import { activeCatalog } from '../catalog/activeCatalog';
import { groupLibrary, singleGroup, type SeriesGroup } from './seriesGroups';
import { matchSeries, seriesMatchVersion } from './seriesMatch';
import { torrents } from '../store/library';
import { lang, t } from '../i18n';
import { airDateText } from './seriesStatus';
import { parseEpisode, type TorrentFile } from './episodes';
import { resetSeasonTotals } from './episodesOutOf';
import { isObject, loadJson, saveJson } from '../store/storage';

export interface ShowInfo {
  id: number;
  title: string;
  original: string;
  year: number;
  /** The season numbers TMDB lists (no specials). */
  seasons: number[];
  /** The show's poster, '' when TMDB has none. */
  poster: string;
  /** A season's own poster, by season number. */
  seasonPosters: { [n: number]: string };
  /** `episode_count` of each season from the show card. Season details raise a season when they know more. */
  episodeCounts: { [n: number]: number };
}

const shows = new Map<string, Promise<ShowInfo | null>>();
const episodeNames = new Map<string, string>();
let nameLang = '';

// The names live on the device as well (tsp.epNames), for the language they were read in: after a restart the
// series rows show «Пирамида» at once instead of the episode code until TMDB answers again.
const NAMES_KEY = 'tsp.epNames';
/** How many episode titles are kept; the oldest are dropped first. */
export const EP_MAX = 400;
let saveTimer: ReturnType<typeof setTimeout> | 0 = 0;

function loadNames(): void {
  const raw = loadJson<unknown>(NAMES_KEY, null, isObject);
  if (!isObject(raw) || raw.l !== nameLang || !isObject(raw.m)) return;
  const m = raw.m;
  Object.keys(m).forEach((k) => {
    const v = m[k];
    if (typeof v === 'string' && v && episodeNames.size < EP_MAX) episodeNames.set(k, v.slice(0, 200));
  });
}

function writeNames(): void {
  const m: { [k: string]: string } = {};
  episodeNames.forEach((v, k) => {
    m[k] = v;
  });
  saveJson(NAMES_KEY, { l: nameLang, m: m });
}

/** One write per burst of loads: a season screen fills dozens of names at once. */
function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    writeNames();
  }, 1000);
}

function trimNames(): void {
  while (episodeNames.size > EP_MAX) {
    const first = episodeNames.keys().next();
    if (first.done) break;
    episodeNames.delete(first.value);
  }
}

function namesFresh(): void {
  const next = lang.peek();
  if (next === nameLang) return;
  nameLang = next;
  episodeNames.clear();
  loadNames();
}

function episodeNameKey(hash: string, season: number, episode: number): string {
  return hash.toLowerCase() + ':' + season + ':' + episode;
}

/** A TMDB episode title already loaded for this file, in the current language. */
export function cachedEpisodeName(hash: string, season: number | null, episode: number | null): string {
  namesFresh();
  if (!hash || season === null || episode === null) return '';
  return episodeNames.get(episodeNameKey(hash, season, episode)) || '';
}

/** Remember a real episode title so playback can send it without waiting on TMDB again. An empty name drops the old one. */
export function rememberEpisodeName(hash: string, season: number, episode: number, name: string): void {
  if (!hash) return;
  namesFresh();
  const key = episodeNameKey(hash, season, episode);
  const real = realEpisodeName(name);
  if (real) episodeNames.set(key, real);
  else episodeNames.delete(key);
  trimNames();
  scheduleSave();
}

/** Drop saved titles for these torrents. A corrected show must not keep the previous show's names. */
export function forgetEpisodeNames(hashes: string[]): void {
  namesFresh();
  const drop = new Set(hashes.map((h) => h.toLowerCase()));
  let gone = false;
  Array.from(episodeNames.keys()).forEach((key) => {
    if (drop.has(key.split(':')[0])) {
      episodeNames.delete(key);
      gone = true;
    }
  });
  if (gone) scheduleSave();
}

/** Forget the matched shows (tests). */
export function resetEpisodeNames(): void {
  shows.clear();
  episodeNames.clear();
  nameLang = '';
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = 0;
  }
  resetSeasonTotals();
}


function infoOf(card: CatalogCard): ShowInfo {
  const seasonPosters: { [n: number]: string } = {};
  const episodeCounts: { [n: number]: number } = {};
  card.seasons.forEach((s) => {
    if (s.poster) seasonPosters[s.number] = s.poster;
    if (s.episodes > 0) episodeCounts[s.number] = s.episodes;
  });
  return {
    id: card.id,
    title: card.title,
    original: card.original,
    year: card.year,
    seasons: card.seasons.map((s) => s.number).filter((n) => n > 0).sort((a, b) => a - b),
    poster: card.poster || '',
    seasonPosters: seasonPosters,
    episodeCounts: episodeCounts,
  };
}

async function match(tor: Torrent): Promise<ShowInfo | null> {
  const g = singleGroup(tor);
  if (!g) return null;
  const card = await matchSeries(g);
  return card ? infoOf(card) : null;
}

function groupOf(tor: Torrent): SeriesGroup | null {
  const list = torrents.peek();
  const rows = groupLibrary(list.length ? list : [tor]);
  for (let i = 0; i < rows.length; i++) {
    const it = rows[i];
    if (it.kind === 'series' && it.members.some((m) => m.hash === tor.hash)) return it;
  }
  return singleGroup(tor);
}

/**
 * The show of a torrent: the series card already matched for its group (a season pack title often does not
 * match TMDB on its own), else a fresh match of this torrent.
 */
export function showForTorrent(tor: Torrent): Promise<ShowInfo | null> {
  const group = groupOf(tor);
  if (!group) return showOf(tor);
  return matchSeries(group).then(
    (card) => (card ? infoOf(card) : showOf(tor)),
    () => showOf(tor),
  );
}

/** The TMDB show of a torrent, matched once per hash; null when there is none or TMDB is out of reach. */
export function showOf(tor: Torrent): Promise<ShowInfo | null> {
  // the visible title is part of the key: a rename must not keep the show found for the old name
  const key = tor.hash + '|' + (tor.title || '') + '|' + String(seriesMatchVersion.peek());
  let p = shows.get(key);
  if (!p) {
    p = match(tor).then(
      (s) => s,
      () => {
        // a failure (offline, no key) is not remembered: the next visit asks again
        shows.delete(key);
        return null;
      },
    );
    shows.set(key, p);
  }
  return p;
}

/** The episodes of one season by number; empty when TMDB has none or cannot be reached. */
export async function seasonEpisodes(show: ShowInfo, n: number): Promise<{ [ep: number]: Episode }> {
  try {
    const d: SeasonDetails = await (await activeCatalog()).season(show.id, n);
    const out: { [ep: number]: Episode } = {};
    const list = Array.isArray(d.episodes) ? d.episodes : [];
    list.forEach((e) => {
      out[e.n] = e;
    });
    // episode_count can list episodes the array does not have yet; the card's count stays when it is already higher
    const total = Math.max(d.episodeCount || 0, Object.keys(out).length);
    if (!show.episodeCounts) show.episodeCounts = {};
    if (total > (show.episodeCounts[n] || 0)) show.episodeCounts[n] = total;
    return out;
  } catch {
    return {};
  }
}

/** «Star.Trek.S04E01.1080p» as a readable name: dots and underscores to spaces. */
export function cleanFileName(name: string): string {
  return name.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** «Эпизод 7», «Episode 7», «Серия 7»: TMDB's stand-in for an episode with no name yet. */
const PLACEHOLDER_NAME = /^(\u044d\u043f\u0438\u0437\u043e\u0434|episode|\u0441\u0435\u0440\u0438\u044f)\s*\d+$/i;

/** The episode's real name: '' for none or a placeholder («Эпизод 7»). */
export function realEpisodeName(name: string): string {
  const n = (name || '').trim();
  return PLACEHOLDER_NAME.test(n) ? '' : n;
}

/** The episodes of a torrent's seasons by number, as TMDB lists them. */
export type EpisodeMap = { [season: number]: { [ep: number]: Episode } };

/**
 * Every episode TMDB lists for a season, in order (the release's files are not known: it does not answer and was
 * never seen on this device). The same shape as an announced episode, its air date included.
 */
export function seasonEpisodeList(eps: EpisodeMap, season: number): ComingEpisode[] {
  const m = eps[season];
  if (!m) return [];
  return Object.keys(m)
    .map(Number)
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
    .map((n) => ({ season, episode: n, name: realEpisodeName(m[n].title), airDate: m[n].airDate || '' }));
}

/** An announced episode the torrent does not have yet (a muted row after its last one). */
export interface ComingEpisode { season: number; episode: number; name: string; airDate: string; }

/**
 * The episodes TMDB announces after the torrent's last one of each season: dated today or later, numbered past the
 * last file of that season, in order. `have`: season → the last episode number among the files.
 */
export function comingEpisodes(have: { [season: number]: number }, eps: EpisodeMap, today: string): ComingEpisode[] {
  const out: ComingEpisode[] = [];
  Object.keys(have)
    .map(Number)
    .sort((a, b) => a - b)
    .forEach((s) => {
      const m = eps[s];
      if (!m) return;
      Object.keys(m)
        .map(Number)
        .sort((a, b) => a - b)
        .forEach((n) => {
          const e = m[n];
          if (n > have[s] && e.airDate && e.airDate >= today) out.push({ season: s, episode: n, name: realEpisodeName(e.title), airDate: e.airDate });
        });
    });
  return out;
}

/** The last episode number of each season among the files (what `comingEpisodes` counts from). */
export function lastEpisodes(files: TorrentFile[]): { [season: number]: number } {
  const out: { [season: number]: number } = {};
  files.forEach((f) => {
    const pe = parseEpisode(f.path);
    if (pe.season !== null && pe.episode !== null && (out[pe.season] === undefined || pe.episode > out[pe.season])) out[pe.season] = pe.episode;
  });
  return out;
}

/** The title of an announced episode beside its code (the TV row): «Пирамида», or «Серия 8» without a real name. */
export function comingEpisodeTitle(e: ComingEpisode): string {
  return e.name || t('library.episode', { n: e.episode });
}

/** The name of an announced episode: «7. Пирамида», or «Серия 8» while TMDB has no real name for it. */
export function comingEpisodeName(e: ComingEpisode): string {
  return e.name ? e.episode + '. ' + e.name : comingEpisodeTitle(e);
}

/** «выйдет 8 окт.». */
export function comingEpisodeDate(e: ComingEpisode, now: number = Date.now()): string {
  return t('torrent.screen.episodeComes', { date: airDateText(e.airDate, now) });
}

/** The text of an announced episode's muted row: «7. Пирамида · выйдет 8 окт.», «Серия 8 · выйдет 15 окт.». */
export function comingEpisodeText(e: ComingEpisode, now: number = Date.now()): string {
  return comingEpisodeName(e) + ' · ' + comingEpisodeDate(e, now);
}
