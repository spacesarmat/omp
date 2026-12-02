import { describe, it, expect, afterEach, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { cachedMovieId, useMovieCard } from '../../src/lib/useMovieCard';
import { movieName, rememberMovie, resetMovieNames } from '../../src/lib/movieNames';
import { setCatalogProvider } from '../../src/catalog/activeCatalog';
import type { Torrent } from '../../src/api/types';

const item = (kind: 'tv' | 'movie', id: number, year: number) => ({ kind, id, title: 'x', original: 'x', year, poster: '', rating: 0 });
const search = vi.fn();
const card = vi.fn();
const stub: any = { search, card };

let seen: any = 'unset';
function Probe({ tor }: { tor?: Torrent }) {
  seen = useMovieCard(tor);
  return null;
}
const flush = () => act(async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); });
let host: HTMLElement;
async function mount(tor?: Torrent) {
  host = document.createElement('div');
  act(() => render(h(Probe, { tor }), host));
  await flush();
}

afterEach(() => {
  act(() => render(null, host));
  localStorage.removeItem('tsp.movieTmdb');
  resetMovieNames();
  setCatalogProvider(null);
  search.mockReset();
  card.mockReset();
  seen = 'unset';
});

describe('useMovieCard', () => {
  it('finds the film by the library title and year', async () => {
    setCatalogProvider(() => Promise.resolve(stub));
    search.mockResolvedValue({ items: [item('movie', 8, 2023)], pages: 1 });
    card.mockResolvedValue({ kind: 'movie', id: 8, cast: [] });
    await mount({ hash: 'mc1', title: 'Тихий сигнал / Quiet Signal (2023) BDRip 1080p', category: 'movie' } as Torrent);
    expect(search).toHaveBeenCalledWith('Тихий сигнал', 1);
    expect(seen).toEqual({ kind: 'movie', id: 8, cast: [] });
  });
  it('persists a successful match for the library to read after a reload', async () => {
    const hash = 'saved-match';
    setCatalogProvider(() => Promise.resolve(stub));
    search.mockResolvedValue({ items: [item('movie', 18, 2022)], pages: 1 });
    card.mockResolvedValue({ kind: 'movie', id: 18, title: 'Тихие воды', year: 2022, cast: [] });
    await mount({ hash, title: 'Still Waters (2022) BDRip 1080p', category: 'movie' } as Torrent);
    resetMovieNames();
    expect(movieName(hash)).toBe('Тихие воды');
  });

  it('returns a saved id for an unopened release even if TMDB is offline', async () => {
    const hash = 'offline-match';
    rememberMovie(hash, { id: 19, title: 'Тихая ночь', year: 2022 });
    resetMovieNames();
    expect(cachedMovieId(hash.toUpperCase())).toBe(19);
    expect(cachedMovieId('unknown-match')).toBe(0);
    setCatalogProvider(() => Promise.reject(new Error('catalog:offline')));
    await mount({ hash, title: 'Silent Night (2022)', category: 'movie' } as Torrent);
    expect(cachedMovieId(hash)).toBe(19);
    expect(movieName(hash)).toBe('Тихая ночь');
  });
  it('never asks for a series', async () => {
    setCatalogProvider(() => Promise.resolve(stub));
    await mount({ hash: 'mc2', title: 'Dark Matter S01 (2024) 1080p', category: 'tv' } as Torrent);
    expect(search).not.toHaveBeenCalled();
    expect(seen).toBeNull();
  });
  it('reads the year from the saved release string when the visible title is clean', async () => {
    setCatalogProvider(() => Promise.resolve(stub));
    search.mockResolvedValue({ items: [item('movie', 11, 2021)], pages: 1 });
    card.mockResolvedValue({ kind: 'movie', id: 11, cast: [] });
    await mount({ hash: 'mc6', title: 'Дюна', category: 'movie', data: JSON.stringify({ omp: { rt: 'Дюна / Dune (2021) 1080p' } }) } as Torrent);
    expect(search).toHaveBeenCalledWith('Дюна', 1);
    expect(seen && seen.id).toBe(11);
  });
  it('is null for a torrent without a year, or none at all', async () => {
    setCatalogProvider(() => Promise.resolve(stub));
    await mount({ hash: 'mc3', title: 'Some Film', category: 'movie' } as Torrent);
    expect(search).not.toHaveBeenCalled();
    expect(seen).toBeNull();
    await mount(undefined);
    expect(seen).toBeNull();
  });
  it('is null when TMDB is not reachable', async () => {
    setCatalogProvider(() => Promise.reject(new Error('catalog:nokey')));
    await mount({ hash: 'mc4', title: 'Quiet Signal (2021)', category: 'movie' } as Torrent);
    expect(seen).toBeNull();
  });
  it('remembers the card by hash', async () => {
    setCatalogProvider(() => Promise.resolve(stub));
    search.mockResolvedValue({ items: [item('movie', 9, 2022)], pages: 1 });
    card.mockResolvedValue({ kind: 'movie', id: 9, cast: [] });
    const tor = { hash: 'mc5', title: 'Quiet Hour (2022)', category: 'movie' } as Torrent;
    await mount(tor);
    act(() => render(null, host));
    search.mockClear();
    await mount(tor);
    expect(search).not.toHaveBeenCalled();
    expect(seen).toEqual({ kind: 'movie', id: 9, cast: [] });
  });
});
