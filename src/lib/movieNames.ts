// The TMDB title of a film this device (or a synced one) has matched. The library tile shows a name, not the
// release file: the series match is saved the same way in seriesMatch.ts (tsp.seriesTmdb), and a film had only an
// in-memory cache that lived on one screen. Titles are per language: TMDB answers in the UI language.
import { isObject, loadJson, saveJson } from '../store/storage';
import { lang } from '../i18n';

const SAVED_KEY = 'tsp.movieTmdb';
/** How many films are remembered; a library of thousands still keeps the recent ones. */
export const MOVIE_MAX = 80;

interface MovieRow {
  id: number;
  title: string;
  year: number;
  l: string;
  at: number;
}

let rows: { [hash: string]: MovieRow } | null = null;

function read(): { [hash: string]: MovieRow } {
  if (rows) return rows;
  const raw = loadJson<{ [k: string]: unknown }>(SAVED_KEY, {}, isObject);
  const out: { [hash: string]: MovieRow } = {};
  const now = lang.peek();
  Object.keys(raw).forEach((k) => {
    const v = raw[k];
    if (!isObject(v)) return;
    if (typeof v.title !== 'string' || !v.title) return;
    if (typeof v.id !== 'number' || v.id <= 0) return;
    // another language's title is not this language's name: the film is looked up again
    if (v.l !== now) return;
    out[k.toLowerCase()] = {
      id: v.id,
      title: String(v.title).slice(0, 200),
      year: typeof v.year === 'number' ? v.year : 0,
      l: now,
      at: typeof v.at === 'number' ? v.at : 0,
    };
  });
  rows = out;
  return out;
}

function write(): void {
  const map: { [k: string]: MovieRow } = rows || {};
  saveJson(SAVED_KEY, map);
}

/** Remember the film a torrent is (a TMDB title, its id and year), newest last, the oldest beyond MOVIE_MAX dropped. */
export function rememberMovie(hash: string, card: { id: number; title: string; year: number }, now: number = Date.now()): void {
  const h = (hash || '').toLowerCase();
  if (!h || !card || !card.title || card.id <= 0) return;
  const map = read();
  map[h] = { id: card.id, title: String(card.title).slice(0, 200), year: card.year || 0, l: lang.peek(), at: now };
  const keys = Object.keys(map);
  if (keys.length > MOVIE_MAX) {
    keys
      .sort((a, b) => (map[a].at || 0) - (map[b].at || 0))
      .slice(0, keys.length - MOVIE_MAX)
      .forEach((k) => delete map[k]);
  }
  rows = map;
  write();
}

/** The TMDB title of this film, '' when it was never matched (or matched in another language). */
export function movieName(hash: string): string {
  const h = (hash || '').toLowerCase();
  if (!h) return '';
  const row = read()[h];
  return row ? row.title : '';
}

/** The remembered TMDB id of this film; 0 when unknown. */
export function movieId(hash: string): number {
  const h = (hash || '').toLowerCase();
  const row = h ? read()[h] : undefined;
  return row ? row.id : 0;
}

/** Tests: forget the in-memory copy (the stored one reloads on the next read). */
export function resetMovieNames(): void {
  rows = null;
}
