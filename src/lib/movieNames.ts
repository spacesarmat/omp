// The TMDB title of a film this device (or a synced one) has matched. The library tile shows a name, not the
// release file: the series match is saved the same way in seriesMatch.ts (tsp.seriesTmdb), and a film had only an
// in-memory cache that lived on one screen.
// Titles are kept per language (TMDB answers in the UI language, and a person switches it without restarting the
// app), the TMDB id is language-neutral.
import { isObject, loadJson, saveJson } from '../store/storage';
import { lang } from '../i18n';

const SAVED_KEY = 'tsp.movieTmdb';
/** How many films are remembered; a library of thousands still keeps the recent ones. */
export const MOVIE_MAX = 80;
/** How many languages one film may hold titles in (a switch-heavy device stays bounded). */
const LANG_MAX = 16;

interface MovieRow {
  id: number;
  year: number;
  at: number;
  t: { [language: string]: string };
}

let rows: { [hash: string]: MovieRow } | null = null;
// grouping films depends on the saved ids as well: a match learned while browsing must invalidate the
// groups cached by the (unchanged) library array
let stamp = 0;

/** A number that changes whenever a saved film match changes. */
export function movieMatchStamp(): number {
  return stamp;
}

function read(): { [hash: string]: MovieRow } {
  if (rows) return rows;
  const raw = loadJson<{ [k: string]: unknown }>(SAVED_KEY, {}, isObject);
  const out: { [hash: string]: MovieRow } = {};
  Object.keys(raw).forEach((k) => {
    const v = raw[k];
    if (!isObject(v) || typeof v.id !== 'number' || v.id <= 0) return;
    const saved = v.t;
    if (!isObject(saved)) return;
    const t: { [language: string]: string } = {};
    Object.keys(saved).forEach((l) => {
      const title = saved[l];
      if (typeof title === 'string' && title && l.length <= 8) t[l] = title.slice(0, 200);
    });
    if (!Object.keys(t).length) return;
    out[k.toLowerCase()] = {
      id: v.id,
      year: typeof v.year === 'number' ? v.year : 0,
      at: typeof v.at === 'number' ? v.at : 0,
      t: t,
    };
  });
  rows = out;
  return out;
}

/** The TMDB title of a film in the current language, '' when it was never matched in this language. */
export function movieName(hash: string): string {
  const h = (hash || '').toLowerCase();
  if (!h) return '';
  const row = read()[h];
  return row ? row.t[lang.peek()] || '' : '';
}

/**
 * The title of the first hash that has one. A film with several releases is one card: the newest release
 * leads the group, and the match usually lives on the release the person opened.
 */
export function movieNameFor(hashes: string[]): string {
  for (let i = 0; i < (hashes || []).length; i++) {
    const name = movieName(hashes[i]);
    if (name) return name;
  }
  return '';
}

/** The remembered TMDB id of this film (language-neutral); 0 when unknown. */
export function movieId(hash: string): number {
  const h = (hash || '').toLowerCase();
  const row = h ? read()[h] : undefined;
  return row ? row.id : 0;
}

/** Remember the film a torrent is, under the language the answer came in; the oldest films are dropped. */
export function rememberMovie(hash: string, card: { id: number; title: string; year: number }, now: number = Date.now()): void {
  const h = (hash || '').toLowerCase();
  const language = lang.peek();
  if (!h || !card || !card.title || card.id <= 0) return;
  const map = read();
  const old = map[h] || { id: card.id, year: card.year || 0, at: 0, t: {} };
  const t: { [language: string]: string } = {};
  const keys = Object.keys(old.t).filter((l) => l !== language);
  // an old device could hold more than LANG_MAX languages: the oldest entries go with the oldest film
  keys.slice(0, Math.max(0, LANG_MAX - 1)).forEach((l) => {
    t[l] = old.t[l];
  });
  t[language] = String(card.title).slice(0, 200);
  map[h] = { id: card.id, year: card.year || old.year || 0, at: now, t: t };
  const all = Object.keys(map);
  if (all.length > MOVIE_MAX) {
    all
      .sort((a, b) => (map[a].at || 0) - (map[b].at || 0))
      .slice(0, all.length - MOVIE_MAX)
      .forEach((k) => delete map[k]);
  }
  rows = map;
  stamp++;
  saveJson(SAVED_KEY, map);
}

/** Tests: forget the in-memory copy (the stored one reloads on the next read). */
export function resetMovieNames(): void {
  rows = null;
}
