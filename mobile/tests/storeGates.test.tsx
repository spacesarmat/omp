// Магазинная сборка телефона: что закрыто кроме списка маршрутов (он - в storeBuild.test.ts).
// Здесь проверяется поведение: своя библиотека остаётся, поиск по трекерам, подписки и загрузки выключены.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const flag = vi.hoisted(() => ({ store: false }));
vi.mock('../../src/storeMode', async (original) => {
  const real = (await (original as () => Promise<{ STORE_HIDDEN_ROUTES: string[] }>)());
  return {
    get STORE_BUILD() {
      return flag.store;
    },
    publicSearchEnabled: () => !flag.store,
    STORE_HIDDEN_ROUTES: real.STORE_HIDDEN_ROUTES,
    storeHiddenRoute: (name: string) => flag.store && real.STORE_HIDDEN_ROUTES.indexOf(name) >= 0,
  };
});

// the tracker search of the add screen: a spy proves no query leaves the phone in the store build
const recall = vi.hoisted(() =>
  vi.fn(() => ({
    sourceIds: [] as string[],
    results: () => [],
    pending: () => [] as string[],
    answered: () => [] as string[],
    failed: () => [] as string[],
    done: Promise.resolve(),
    cancel: () => {},
  })),
);
vi.mock('../../src/sources/recallSearch', () => ({ searchRecall: recall }));

import { Add, resetAddSearch, resetSearchScope } from '../src/screens/Add';
import { Series } from '../src/screens/Series';
import { Settings } from '../src/screens/Settings';
import { setCatalogClientForTests } from '../src/catalog/phoneCatalog';
import { catalogMode, setCatalogMode } from '../src/catalog/phoneCatalog';
import { resetSeriesMatches } from '../../src/lib/seriesMatch';
import { groupLibrary, type SeriesGroup } from '../../src/lib/seriesGroups';
import { navigate, resetTo } from '../src/nav';
import { reloadProgress, serverViewed } from '../../src/store/progress';
import { applyLanguageSetting } from '../../src/i18n';
import type { CatalogCard, CatalogTitle, SeasonDetails } from '../../src/catalog/tmdb';
import type { CatalogClient } from '../../src/catalog/client';
import type { Torrent } from '../../src/api/types';
import { monitorNative } from '../src/monitor/native';
import { setTvSearch, tvSearchOn } from '../src/tv/phoneRpc';
import { applySchedule } from '../src/monitor/ui';
import { checkLocalServerUpdate, localUpdatePrompt, setLocalServerDeps } from '../src/server/localServer';
import { checkComponentUpdates, componentPrompt } from '../../src/store/componentUpdates';
import { addServer, setActiveServer, servers } from '../../src/store/servers';
import { torrents } from '../../src/store/library';
import { HOST_NAME, type HostPort } from '../src/monitor/host';

const server = 'http://192.168.1.30:8090';
const GB = 1024 ** 3;
const filesOf = (names: string[]) => JSON.stringify({ TorrServer: { Files: names.map((p, i) => ({ id: i + 1, path: p, length: 1000 })) } });
const DUNE: Torrent = { hash: 'd'.repeat(40), title: 'Dune (2021) 2160p', category: 'movie', stat: 3, torrent_size: 12 * GB, timestamp: 1, data: filesOf(['Dune (2021) 2160p.mkv']) };
const S1: Torrent = { hash: 's1', title: 'Тёмная материя / Dark Matter (2024) [S01] 1080p WEB-DL', category: 'tv', stat: 3, torrent_size: 4 * GB, timestamp: 1, data: filesOf(['S01E01.mkv', 'S01E02.mkv']) };
const S2: Torrent = { hash: 's2', title: 'Тёмная материя / Dark Matter (2025) [S02] 2160p WEB-DL', category: 'tv', stat: 3, torrent_size: 6 * GB, timestamp: 4, data: filesOf(['S02E01.mkv', 'S02E02.mkv']) };
const FOUND: CatalogTitle[] = [{ kind: 'tv', id: 22, title: 'Тёмная материя', original: 'Dark Matter', year: 2024, poster: '', rating: 7.6 }];
// season 3 is missing from the library, season 4 has not aired yet
const SHOW: CatalogCard = {
  kind: 'tv', id: 22, title: 'Тёмная материя', original: 'Dark Matter', year: 2024, poster: '', rating: 7.6,
  backdrop: '', genres: [], runtime: 50, overview: '', cast: [], airing: true,
  seasons: [
    { number: 4, episodes: 8, year: 2027, aired: 0, airDate: '2099-01-01' },
    { number: 3, episodes: 10, year: 2026, aired: 0, airDate: '2026-01-10' },
    { number: 2, episodes: 10, year: 2025, aired: 10 },
    { number: 1, episodes: 9, year: 2024, aired: 9 },
  ],
};

async function flush() {
  await act(async () => {
    for (let i = 0; i < 15; i++) await Promise.resolve();
  });
}

let el: HTMLElement;
function mount(node: preact.JSX.Element): void {
  document.body.innerHTML = '<div id="app"></div>';
  el = document.getElementById('app')!;
  act(() => render(node, el));
}
const button = (text: string) =>
  Array.from(el.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === text) as HTMLButtonElement | undefined;
const chip = (text: string) => (Array.from(el.querySelectorAll('.m-chip')).find((c) => (c.textContent || '').trim() === text) as HTMLButtonElement | undefined);

function fakeCatalog(): void {
  setCatalogClientForTests({
    novelties: vi.fn(() => Promise.resolve({ items: [], pages: 0 })),
    discover: vi.fn(() => Promise.resolve({ items: [], pages: 0 })),
    search: vi.fn(() => Promise.resolve({ items: FOUND, pages: 1 })),
    card: vi.fn(() => Promise.resolve(SHOW)),
    season: vi.fn((_id: number, n: number): Promise<SeasonDetails> =>
      Promise.resolve({ number: n, name: 'Сезон ' + n, airDate: n === 3 ? '2098-01-01' : n === 4 ? '2099-01-01' : '', overview: '', episodes: [] }),
    ),
  } as unknown as CatalogClient);
}

function seriesKey(): string {
  return (groupLibrary([S1, S2]).find((x) => x.kind === 'series') as SeriesGroup).key;
}

function type(sel: string, v: string): void {
  const input = el.querySelector(sel) as HTMLInputElement;
  act(() => {
    input.value = v;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('store build gates', () => {
  beforeEach(() => {
    flag.store = true;
    localStorage.clear();
    recall.mockClear();
    addServer({ url: server, name: 'TS' });
    setActiveServer(server);
    torrents.value = [DUNE, S1, S2];
    reloadProgress();
    serverViewed.value = [];
    resetSeriesMatches();
    fakeCatalog();
    resetTo({ name: 'library' });
  });

  afterEach(() => {
    flag.store = false;
    servers.value = [];
    torrents.value = [];
    resetAddSearch();
    resetSearchScope();
    setCatalogMode('mine');
    setCatalogClientForTests(null);
    document.body.innerHTML = '';
    delete (window as unknown as { [HOST_NAME]?: HostPort })[HOST_NAME];
  });

  it('finds the user\'s own release in the add screen and offers no way out to trackers', async () => {
    mount(<Add />);
    await flush();
    // the «Мои / Обзор / Источники» switch is not offered at all
    expect(el.querySelectorAll('[data-scope]').length).toBe(0);
    type('input[type="search"]', 'Dune');
    await flush();
    // the card of the own server is really there (not an empty result list)
    expect(el.querySelector('[data-search-mine="list"]')).not.toBeNull();
    expect(Array.from(el.querySelectorAll('[data-mine-item]')).some((r) => (r.textContent || '').includes('Dune'))).toBe(true);
    // and nothing offers to continue in the catalog or on tracker sites
    expect(el.querySelectorAll('[data-search-to]').length).toBe(0);
  });

  it('says nothing was found without offering the tracker search', async () => {
    mount(<Add />);
    await flush();
    type('input[type="search"]', 'ZZZ нет такого');
    await flush();
    expect(el.querySelector('[data-search-mine="none"]')).not.toBeNull();
    expect(el.querySelectorAll('[data-search-to]').length).toBe(0);
  });

  it('keeps the controls for the user\'s own link and torrent file', async () => {
    mount(<Add />);
    await flush();
    expect(el.querySelector('[data-magnet-open]')).not.toBeNull();
    expect(el.querySelector('[data-torrent-open]')).not.toBeNull();
    act(() => (el.querySelector('[data-magnet-open]') as HTMLElement).click());
    expect(el.querySelector('[data-magnet-block]')).not.toBeNull();
    expect(el.querySelector('[data-magnet-block] button')).not.toBeNull();
  });

  it('does not search trackers when a screen asks it to run a search', async () => {
    // «Найти раздачи» of a missing season arrives as { query, run: true }
    mount(<Add query="тёмная материя s03" run />);
    await flush();
    expect(recall).not.toHaveBeenCalled();
    // the same mount in a regular build does search: the assertion above can actually fail
    flag.store = false;
    resetAddSearch();
    resetSearchScope();
    mount(<Add query="тёмная материя s03" run />);
    await flush();
    flag.store = true;
    expect(recall).toHaveBeenCalled();
  });

  it('hides the tracker actions of a saved series and keeps its seasons', async () => {
    navigate({ name: 'series', key: seriesKey() });
    mount(<Series seriesKey={seriesKey()} />);
    await flush();
    const missing = chip('Найти сезон 3');
    expect(missing).toBeDefined();
    act(() => missing!.click());
    await flush();
    // the season is selectable, but the way to a tracker search is gone
    expect(el.querySelector('.m-sh-missing')).not.toBeNull();
    expect(button('Найти раздачи')).toBeUndefined();
    const future = el.querySelector('.m-chip-future') as HTMLButtonElement | null;
    expect(future).not.toBeNull();
    act(() => future!.click());
    await flush();
    // a reminder is a subscription this build never checks: neither «Напомнить» nor its state
    expect(button('Напомнить')).toBeUndefined();
    expect(button('Напоминание включено')).toBeUndefined();
  });

  it('does not let the catalog mode leave «Мои»', () => {
    setCatalogMode('discover');
    expect(catalogMode.value).toBe('mine');
  });

  it('hides the settings rows whose screens are closed and still reports an empty search', async () => {
    mount(<Settings />);
    await flush();
    expect(el.querySelectorAll('.m-set-row').length).toBeGreaterThan(0);
    type('[data-settings-search]', 'Где искать');
    await flush();
    // the row leads to the closed `sources` screen, so it is gone, and its words no longer count as a hit
    expect(el.querySelector('[data-row="sources"]')).toBeNull();
    expect(el.querySelector('[data-settings-empty]')).not.toBeNull();
    type('[data-settings-search]', 'Следить за новым');
    await flush();
    expect(el.querySelector('[data-row="monitor"]')).toBeNull();
    expect(el.querySelector('[data-settings-empty]')).not.toBeNull();
  });

  it('cancels the background check schedule', async () => {
    const seen: { enabled: boolean }[] = [];
    const native = monitorNative as { available: boolean; schedule(o: { enabled: boolean }): Promise<void> };
    const wasAvailable = native.available;
    const wasSchedule = native.schedule;
    native.available = true;
    native.schedule = (o) => {
      seen.push({ enabled: o.enabled });
      return Promise.resolve();
    };
    try {
      await applySchedule({ enabled: true, hours: 6, wifiOnly: false, episodes: true, better: true });
    } finally {
      native.schedule = wasSchedule;
      native.available = wasAvailable;
    }
    expect(seen).toEqual([{ enabled: false }]);
  });

  it('releases the background page instead of waiting for its deadline', async () => {
    const sent: { op?: string }[] = [];
    (window as unknown as { [HOST_NAME]: HostPort })[HOST_NAME] = {
      postMessage: (m: string) => {
        sent.push(JSON.parse(m));
      },
      onmessage: null,
    };
    vi.resetModules();
    await import('../src/monitor/main');
    const ops = sent.map((m) => m.op);
    // the run is reported finished at once: no start request, no waiting for Android's three-minute deadline
    expect(ops).toContain('finish');
    expect(ops).not.toContain('start');
  });

  it('never offers to download a TorrServer binary', async () => {
    setLocalServerDeps({
      native: {
        async localServerInfo() {
          return { supported: true, running: false, binary: 'outdated', pinVersion: 'MatriX.152', version: 'MatriX.145.1' };
        },
      },
    } as never);
    localUpdatePrompt.value = null;
    expect(await checkLocalServerUpdate()).toBe('latest');
    expect(localUpdatePrompt.value).toBeNull();
  });

  it('never offers an APK or a component install', async () => {
    componentPrompt.value = null;
    const result = await checkComponentUpdates({
      playerVersion: () => Promise.resolve('0.1.0'),
      torr: () => Promise.resolve({ version: 'MatriX.145.1', source: 'embedded' }),
      abi: () => Promise.resolve('arm64'),
      fetchJson: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      manual: true,
    });
    expect(result).toBe('latest');
    expect(componentPrompt.value).toBeNull();
  });

  it('labels the TV link without promising a search this build cannot do', async () => {
    // the same module instance Settings reads: setTvSearch from a dynamic import after vi.resetModules() would
    // flip a copy and leave the row in its off branch
    await setTvSearch(true);
    expect(tvSearchOn.value).toBe(true);
    mount(<Settings />);
    await flush();
    const row = el.querySelector('[data-row="tv-search-service"]') as HTMLElement;
    expect(row).not.toBeNull();
    const text = row.textContent || '';
    expect(text).toContain('Связь с телевизором');
    // the exact hint, not merely the word: the off branch used to pass a check on a substring
    expect(text).toContain('Телевизор получает через этот телефон подписку, поиск раздач в этой сборке выключен');
    expect(text).not.toContain('Выключено');
    expect(text).not.toContain('ищет');
  });

  it('serves the TV search server no trackers', async () => {
    vi.resetModules();
    const { createRpcHandler } = await import('../src/rpc/handler');
    const source = { id: 'nnmclub', name: 'NNM', kind: 'builtin', search: vi.fn() } as never;
    const handler = createRpcHandler({ sources: () => [source], ctx: () => ({}) as never, now: () => 0 });
    expect(await handler.dispatch('sources', {})).toEqual({ sources: [] });
    await expect(handler.dispatch('search', { query: 'dune' })).rejects.toMatchObject({ code: 'unknown_method' });
    await expect(handler.dispatch('setSourceEnabled', { id: 'nnmclub', on: true })).rejects.toMatchObject({ code: 'unknown_method' });
    // subscriptions are tracker searches on a schedule: the methods are absent, as on an older phone build
    await expect(handler.dispatch('feed', {})).rejects.toMatchObject({ code: 'unknown_method' });
    // the account channel the TV needs for ad hiding stays: the remote keeps working
    expect(await handler.dispatch('ompSubscribed', {})).toEqual({ subscribed: false });
  });
});
