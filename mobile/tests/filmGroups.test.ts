// «Мои» on the phone: the releases of one film are one card (same TMDB id, else the same normalized title and year).
import { describe, it, expect, beforeEach } from 'vitest';
import { groupPhoneLibrary, filmReleases, phoneItemHashes } from '../src/lib/filmGroups';
import { reloadProgress, saveProgress, serverViewed } from '../../src/store/progress';
import { rememberMovie, resetMovieNames } from '../../src/lib/movieNames';
import type { Torrent } from '../../src/api/types';

const film = (hash: string, title: string, timestamp: number): Torrent => ({ hash, title, category: 'movie', stat: 3, torrent_size: 1, timestamp });
const A1 = film('a1', 'Полуночный архив / Midnight Archive (2026) WEB-DL 1080p', 3);
const A2 = film('a2', 'Полуночный архив / Midnight Archive (2026) BDRip 2160p | Лицензия', 2);
const OLD = film('a3', 'Полуночный архив / Midnight Archive (1998) DVDRip', 1);
const OTHER = film('b1', 'Неоновые реки / Neon Rivers (2025) WEB-DL 1080p', 4);
const S1: Torrent = { hash: 's1', title: 'Тёмная материя / Dark Matter (2024) [S01] 1080p', category: 'tv', stat: 3, timestamp: 5, file_stats: [{ id: 1, path: 'S01E01.mkv', length: 1 }, { id: 2, path: 'S01E02.mkv', length: 1 }] };

beforeEach(() => {
  localStorage.clear();
  resetMovieNames();
  reloadProgress();
  serverViewed.value = [];
});

describe('film groups and a TMDB id learned later', () => {
  const X1 = film('x1', 'Северный маяк / Northern Beacon (2021) WEB-DL 1080p', 5);
  const X2 = film('x2', 'Маяк на севере / Beacon North (2022) BDRip 2160p', 6);

  it('regroups the same array instance when a match arrives', () => {
    const list = [X1, X2];
    expect(filmReleases(list, X1).map((t) => t.hash)).toEqual(['x1']);
    // the library array is untouched: only the saved TMDB ids changed
    rememberMovie('x1', { id: 900, title: 'Маяк', year: 2021 }, 1);
    rememberMovie('x2', { id: 900, title: 'Маяк', year: 2021 }, 2);
    expect(filmReleases(list, X1).map((t) => t.hash).sort()).toEqual(['x1', 'x2']);
  });
});

describe('groupPhoneLibrary', () => {
  it('two releases of the same title and year are one card; another year or film stays apart', () => {
    const items = groupPhoneLibrary([OTHER, A1, A2, OLD]);
    expect(items.map((x) => x.kind)).toEqual(['torrent', 'film', 'torrent']);
    const g = items[1];
    if (g.kind !== 'film') throw new Error('no film');
    expect(g.members.map((m) => m.hash)).toEqual(['a1', 'a2']);
    // the newest release leads the card
    expect(g.lead.hash).toBe('a1');
    expect(phoneItemHashes(items).sort()).toEqual(['a1', 'a2', 'a3', 'b1']);
  });

  it('the release watched last leads', () => {
    saveProgress('a2', 1, 600, 6000);
    const g = groupPhoneLibrary([A1, A2]).find((x) => x.kind === 'film');
    expect(g && g.kind === 'film' ? g.lead.hash : '').toBe('a2');
  });

  it('a release watched to the end still leads', () => {
    saveProgress('a2', 1, 5900, 6000);
    const g = groupPhoneLibrary([A1, A2]).find((x) => x.kind === 'film');
    expect(g && g.kind === 'film' ? g.lead.hash : '').toBe('a2');
  });

  it('with no history here, the release being watched on the TV leads', () => {
    serverViewed.value = [{ hash: 'a2', file_index: 1, timecode: 900 }];
    const g = groupPhoneLibrary([A1, A2]).find((x) => x.kind === 'film');
    expect(g && g.kind === 'film' ? g.lead.hash : '').toBe('a2');
  });

  it('a series release is never part of a film', () => {
    const S1B: Torrent = { ...S1, hash: 's1b', title: 'Тёмная материя / Dark Matter (2024) [S01] 2160p' };
    const items = groupPhoneLibrary([S1, S1B, A1, A2]);
    expect(items.filter((x) => x.kind === 'film').length).toBe(1);
    const one = items.find((x) => x.kind === 'film');
    expect(one && one.kind === 'film' ? one.members.map((m) => m.hash) : []).toEqual(['a1', 'a2']);
    expect(phoneItemHashes(items).sort()).toEqual(['a1', 'a2', 's1', 's1b']);
  });

  it('a search keeps the whole film when one release matches', () => {
    const items = groupPhoneLibrary([A1, A2, OTHER], '2160p');
    expect(items.length).toBe(1);
    expect(items[0].kind).toBe('film');
  });
});

describe('filmReleases', () => {
  it('rebuilds release groups when the library list is replaced', () => {
    const initial = [A1, OTHER];
    expect(filmReleases(initial, A1)).toEqual([A1]);
    expect(filmReleases(initial, OTHER)).toEqual([OTHER]);

    // Neither release title matches. A saved TMDB id links the aliases even before either is opened.
    rememberMovie(A1.hash, { id: 10, title: 'Полуночный архив', year: 2026 });
    rememberMovie(OTHER.hash, { id: 10, title: 'Полуночный архив', year: 2026 });
    resetMovieNames();
    const refreshed = initial.slice();
    expect(filmReleases(refreshed, A1)).toEqual([A1, OTHER]);
    expect(filmReleases(refreshed, OTHER)).toEqual([A1, OTHER]);

    expect(filmReleases([A1], A1)).toEqual([A1]);
  });

  it('lists the releases of the film, itself included; none for a lone film or a series', () => {
    expect(filmReleases([A1, OTHER, A2], A2).map((x) => x.hash)).toEqual(['a1', 'a2']);
    expect(filmReleases([A1, OTHER], OTHER).map((x) => x.hash)).toEqual(['b1']);
    expect(filmReleases([S1, A1], S1)).toEqual([]);
  });
});
