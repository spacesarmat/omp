import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { Torrent } from '../../src/api/types';
import { applyLanguageSetting } from '../../src/i18n';
import { cachedEpisodeName, resetEpisodeNames, seasonEpisodes, showOf, type ShowInfo } from '../../src/lib/episodeNames';
import { useTmdbEpisodes } from '../../src/lib/useTmdbEpisodes';

vi.mock(import('../../src/lib/episodeNames'), async (importOriginal) => ({
  ...(await importOriginal()),
  showOf: vi.fn(),
  seasonEpisodes: vi.fn(),
}));

const tor: Torrent = { hash: 'show', title: 'Dark Matter', stat: 3, category: 'tv' };
const show: ShowInfo = { id: 22, title: 'Dark Matter', original: 'Dark Matter', year: 2024, poster: '', seasons: [1, 2], seasonPosters: {}, episodeCounts: {} };
const ep = (n: number, title: string) => ({ n, title, airDate: '2026-10-01', runtime: 45, overview: 'Synopsis' });
const KEY = 'tsp.epNames';

function pendingSeason() {
  type Rows = Awaited<ReturnType<typeof seasonEpisodes>>;
  let resolve!: (rows: Rows) => void;
  const promise = new Promise<Rows>((done) => { resolve = done; });
  return { promise, resolve };
}

function Probe({ seasons }: { seasons: number[] }) {
  const { eps } = useTmdbEpisodes(tor, seasons, true);
  return <>{Object.values(eps).flatMap((season) => Object.values(season).map((row) => row.title)).join(' / ')}</>;
}

let host: HTMLDivElement;
async function mountSeason() {
  act(() => render(<Probe seasons={[1]} />, host));
  await act(async () => { await Promise.resolve(); });
}
beforeEach(() => {
  host = document.createElement('div');
  resetEpisodeNames();
  localStorage.setItem(KEY, JSON.stringify({
    ru: { 'show:1:1': 'Пилот', 'show:1:2': 'Переправа', 'show:2:1': 'Возвращение' },
  }));
  vi.mocked(showOf).mockResolvedValue(show);
});

afterEach(() => {
  act(() => render(null, host));
  resetEpisodeNames();
  localStorage.removeItem(KEY);
  applyLanguageSetting('ru');
  vi.resetAllMocks();
  vi.useRealTimers();
});

describe('useTmdbEpisodes', () => {
  it('shows only the requested saved season while loading and overlays the fresh rows', async () => {
    const fresh = pendingSeason();
    vi.mocked(seasonEpisodes).mockReturnValue(fresh.promise);

    await mountSeason();
    expect(host.textContent).toBe('Пилот / Переправа');

    await act(async () => fresh.resolve({ 1: ep(1, 'Начало'), 2: ep(2, 'Episode 2'), 3: ep(3, 'Финал') }));
    expect(host.textContent).toBe('Начало / Переправа / Финал');

    await act(async () => render(<Probe seasons={[]} />, host));
    expect(host.textContent).toBe('');
  });

  it('stores a late season response in the language used for its request', async () => {
    vi.useFakeTimers();
    const fresh = pendingSeason();
    vi.mocked(seasonEpisodes).mockReturnValue(fresh.promise);
    await mountSeason();
    expect(seasonEpisodes).toHaveBeenCalledWith(show, 1);

    applyLanguageSetting('en');
    await act(async () => fresh.resolve({ 1: ep(1, 'Начало') }));
    vi.advanceTimersByTime(1100);
    resetEpisodeNames();
    expect(cachedEpisodeName(tor.hash, 1, 1)).toBe('');

    applyLanguageSetting('ru');
    expect(cachedEpisodeName(tor.hash, 1, 1)).toBe('Начало');
  });
});
describe('a late season answer of another language', () => {
  it('stores it, but does not show it on the screen that switched away', async () => {
    vi.useFakeTimers();
    const fresh = pendingSeason();
    vi.mocked(seasonEpisodes).mockReturnValue(fresh.promise);
    await mountSeason();
    expect(host.textContent).toBe('Пилот / Переправа');

    applyLanguageSetting('en');
    await act(async () => fresh.resolve({ 1: ep(1, 'Начало'), 2: ep(2, 'Переправа заново') }));
    // the screen speaks English now: the Russian answer must not appear on it
    expect(host.textContent || '').not.toContain('Начало');
    expect(host.textContent || '').not.toContain('Переправа заново');

    vi.advanceTimersByTime(1100);
    const stored = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(stored.ru['show:1:1']).toBe('Начало');
    expect(stored.en === undefined || stored.en['show:1:1'] === undefined).toBe(true);
  });
});
