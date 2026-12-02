import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { Library } from '../src/screens/Library';
import { Series } from '../src/screens/Series';
import { currentRoute, navigate, resetTo } from '../src/nav';
import { forgetTv, reloadTvs, saveTv } from '../src/tv/tvStore';
import * as tvClient from '../src/tv/tvClient';
import * as watchHere from '../src/watchHere';
import { groupLibrary, findGroup, seriesKey, type SeriesGroup } from '../../src/lib/seriesGroups';
import { updateSettings } from '../../src/store/settings';
import { addServer, setActiveServer, servers, removeServer } from '../../src/store/servers';
import { torrents, libraryTab, libraryQuery, librarySearchOpen } from '../../src/store/library';
import { reloadProgress, saveProgress, serverViewed } from '../../src/store/progress';
import { applyLanguageSetting } from '../../src/i18n';
import { acceptConfirm, confirmText, mountConfirmHost, unmountConfirmHost } from './confirmHost';
import { rememberMovie, resetMovieNames } from '../../src/lib/movieNames';
import { libraryTitle } from '../../src/lib/libraryView';
import { setCatalogClientForTests } from '../src/catalog/phoneCatalog';
import { resetSeriesMatches } from '../../src/lib/seriesMatch';
import { TorrServerClient } from '../../src/api/torrserver';
import { resetTorrentWrites } from '../../src/lib/dataQueue';
import type { Torrent } from '../../src/api/types';

function files(names: string[]) {
  return JSON.stringify({ TorrServer: { Files: names.map((p, i) => ({ id: i + 1, path: p, length: 1000 })) } });
}

const GB = 1024 ** 3;
const S1: Torrent = { hash: 's1', title: 'Темная материя / Dark Matter [S01] 1080p WEB-DL', category: 'tv', stat: 3, torrent_size: 4 * GB, timestamp: 1, data: files(['S01E01.mkv', 'S01E02.mkv']) };
const S2: Torrent = { hash: 's2', title: 'Тёмная материя / Dark Matter [S02] 2160p WEB-DL', category: 'tv', stat: 3, torrent_size: 6 * GB, timestamp: 4, data: files(['S02E01.mkv', 'S02E02.mkv']) };
const STAR: Torrent = { hash: 'st', title: 'Starbound Frontier S02 1080p WEB-DL', category: 'tv', stat: 3, torrent_size: 2 * GB, timestamp: 3, data: files(['S02E01.mkv', 'S02E02.mkv']) };
const M1: Torrent = { hash: 'm1', title: 'Quiet Signal 2160p', category: 'movie', stat: 3, torrent_size: GB, timestamp: 2 };
const M2: Torrent = { hash: 'm2', title: 'Quiet Signal 1080p', category: 'movie', stat: 3, torrent_size: GB, timestamp: 0 };
const ALL = [S1, S2, STAR, M1, M2];

async function flush() {
  await act(async () => {
    for (let i = 0; i < 15; i++) await Promise.resolve();
  });
}

let el: HTMLElement;
let serverList: Torrent[];
let removeSpy: ReturnType<typeof vi.spyOn>;

function mount(node = <Library />) {
  unmountConfirmHost();
  document.body.innerHTML = '<div id="app"></div>';
  el = document.getElementById('app')!;
  act(() => render(node, el));
  mountConfirmHost();
}

const cards = () => Array.from(el.querySelectorAll('.m-card, .m-vrow, .m-crow')) as HTMLElement[];
const seriesCard = () => el.querySelector('.m-series-card') as HTMLElement | null;
const btn = (text: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === text || b.getAttribute('aria-label') === text) as HTMLElement | undefined;

function pointer(target: Element, type: string) {
  act(() => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 10, clientY: 10 }));
  });
}
function longPress(card: Element) {
  pointer(card, 'pointerdown');
  act(() => {
    vi.advanceTimersByTime(500);
  });
  pointer(card, 'pointerup');
}
function tap(card: Element) {
  pointer(card, 'pointerdown');
  pointer(card, 'pointerup');
  act(() => (card as HTMLElement).click());
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  localStorage.clear();
  resetMovieNames();
  reloadTvs();
  reloadProgress();
  for (const s of servers.value.slice()) removeServer(s.id);
  setActiveServer(addServer({ url: 'http://srv:8090' }).id);
  serverList = ALL.slice();
  torrents.value = ALL;
  serverViewed.value = [];
  libraryTab.value = 'all';
  libraryQuery.value = '';
  librarySearchOpen.value = false;
  updateSettings({ libraryView: 'large', librarySort: 'new' });
  resetTo({ name: 'library' });
  vi.spyOn(TorrServerClient.prototype, 'list').mockImplementation(async () => serverList);
  vi.spyOn(TorrServerClient.prototype, 'viewedList').mockResolvedValue([]);
  vi.spyOn(TorrServerClient.prototype, 'tmdbSettings').mockResolvedValue(null);
  removeSpy = vi.spyOn(TorrServerClient.prototype, 'remove').mockImplementation(async (h: string) => {
    serverList = serverList.filter((x) => x.hash !== h);
  });
  // no TMDB: the series screen keeps its simple layout
  resetSeriesMatches();
  const offline = () => Promise.reject(new Error('catalog:offline'));
  setCatalogClientForTests({ novelties: offline, discover: offline, search: offline, card: offline });
});

afterEach(() => {
  unmountConfirmHost();
  if (el) act(() => render(null, el));
  vi.useRealTimers();
  vi.restoreAllMocks();
  updateSettings({ libraryView: 'large' });
  applyLanguageSetting('ru');
  setCatalogClientForTests(null);
});

describe('series grouping', () => {
  it('two seasons of one series are one group; the newest season leads', () => {
    const items = groupLibrary(ALL);
    const groups = items.filter((x) => x.kind === 'series') as SeriesGroup[];
    expect(groups.length).toBe(1);
    expect(groups[0].members.map((m) => m.hash).sort()).toEqual(['s1', 's2']);
    expect(groups[0].seasons).toEqual([1, 2]);
    expect(groups[0].lead.hash).toBe('s2');
  });

  it('a series with one torrent stays plain, films never group, different series are not merged', () => {
    const items = groupLibrary(ALL);
    const plain = items.filter((x) => x.kind === 'torrent').map((x) => (x.kind === 'torrent' ? x.tor.hash : ''));
    expect(plain.sort()).toEqual(['m1', 'm2', 'st']);
    expect(items.length).toBe(4);
  });

  it('the group stands where its first torrent is in the list', () => {
    const items = groupLibrary([S2, M1, S1]);
    expect(items.map((x) => x.kind)).toEqual(['series', 'torrent']);
  });

  it('a query matching one torrent keeps the whole group', () => {
    const items = groupLibrary(ALL, 'S01');
    expect(items.length).toBe(1);
    expect(items[0].kind === 'series' && items[0].members.length).toBe(2);
  });

  it('findGroup reads the series from the whole library', () => {
    const key = (groupLibrary(ALL).find((x) => x.kind === 'series') as SeriesGroup).key;
    expect(key).toBe('темная материя');
    expect(findGroup(ALL, key)!.members.length).toBe(2);
  });

  it('a release titled only in English joins the series titled «Русское / English»', () => {
    const RU3: Torrent = { hash: 'r3', title: 'Звёздный путь: Странные новые миры (3 сезон: 1-10 серии) / Star Trek: Strange New Worlds / 2025 / 4K', category: 'tv', stat: 3, timestamp: 5, data: files(['S03E01.mkv']) };
    const EN2: Torrent = { hash: 'e2', title: 'Star Trek: Strange New Worlds / S2E1-10 of 10 [2023, WEB-DL 2160p]', category: 'tv', stat: 3, timestamp: 9, data: files(['S02E01.mkv']) };
    const EN4: Torrent = { hash: 'e4', title: 'Star Trek: Strange New Worlds / S4E1-10 of 10 [2026, WEB-DL 2160p]', category: 'tv', stat: 3, timestamp: 8, data: files(['S04E01.mkv']) };
    // both names before the bracket: it ties the Russian-titled releases to the English-only ones
    const RU4: Torrent = { hash: 'r4', title: 'Звездный путь: Странные новые миры / Star Trek: Strange New Worlds / S4E1-10 of 10 (2026) WEB-DL [H.264/1080p]', category: 'tv', stat: 3, timestamp: 7, data: files(['S04E01.mkv']) };
    const items = groupLibrary([EN2, RU3, M1, EN4, RU4]);
    const groups = items.filter((x) => x.kind === 'series') as SeriesGroup[];
    expect(groups.length).toBe(1);
    expect(groups[0].members.map((m) => m.hash)).toEqual(['e2', 'r3', 'e4', 'r4']);
    expect(groups[0].seasons).toEqual([2, 3, 4]);
    // the title comes from the release named in both languages, not the newest English-only one
    expect(groups[0].named.hash).toBe('r4');
    // the series screen finds it by any of the names, in any order of the list
    expect(findGroup([RU3, EN4, RU4, EN2], groups[0].key)!.members.length).toBe(4);
    expect(findGroup([EN4, RU3, EN2, RU4], seriesKey(RU3))!.members.length).toBe(4);
  });

  it('a rutracker title with «(3 сезон…)» before its English name joins English-only releases on its own', () => {
    const RU3: Torrent = {
      hash: 'r3',
      title: 'Звёздный путь: Странные новые миры (3 сезон: 1-10 серии) / Star Trek: Strange New Worlds / 2025 / 6 x ПМ, ЛМ, СТ / 4K, HEVC, HDR, DV / Hybrid (2160p)',
      category: 'tv',
      stat: 3,
      timestamp: 5,
      data: files(['S03E01.mkv']),
    };
    const EN2: Torrent = { hash: 'e2', title: 'Star Trek: Strange New Worlds / S2E1-10 of 10 [2023, WEB-DL 2160p]', category: 'tv', stat: 3, timestamp: 9, data: files(['S02E01.mkv']) };
    const EN4: Torrent = { hash: 'e4', title: 'Star Trek: Strange New Worlds / S4E1-10 of 10 [2026, WEB-DL 2160p]', category: 'tv', stat: 3, timestamp: 8, data: files(['S04E01.mkv']) };
    const groups = groupLibrary([EN2, RU3, M1, EN4]).filter((x) => x.kind === 'series') as SeriesGroup[];
    expect(groups.length).toBe(1);
    expect(groups[0].members.map((m) => m.hash)).toEqual(['e2', 'r3', 'e4']);
    expect(groups[0].seasons).toEqual([2, 3, 4]);
    // the card title follows the UI language: the Russian name in a Russian UI, the English one in an English UI
    expect(groups[0].named.hash).toBe('r3');
    expect(libraryTitle(groups[0].named).title).toBe('Звёздный путь: Странные новые миры');
    applyLanguageSetting('en');
    const en = groupLibrary([EN2, RU3, M1, EN4]).filter((x) => x.kind === 'series') as SeriesGroup[];
    expect(en[0].named.hash).toBe('e4');
    expect(libraryTitle(en[0].named).title).toBe('Star Trek: Strange New Worlds');
    // whatever the order of the list
    expect(findGroup([RU3, EN4, EN2], en[0].key)!.named.hash).toBe('e4');
    applyLanguageSetting('ru');
    expect(findGroup([EN4, EN2, RU3], en[0].key)!.named.hash).toBe('r3');
  });

  it('series sharing only the network after the original title are not merged', () => {
    const tv = (hash: string, title: string): Torrent => ({ hash, title, category: 'tv', stat: 3, data: files(['S01E01.mkv']) });
    const items = groupLibrary([
      tv('twd', 'Ходячие мертвецы (Сезон 1) / The Walking Dead / AMC / 2010'),
      tv('bb', 'Во все тяжкие (Сезон 1) / Breaking Bad / AMC / 2008'),
      tv('sh', 'Шерлок (Сезон 1) / Sherlock / BBC / 2010'),
      tv('ke', 'Убивая Еву (Сезон 2) / Killing Eve / BBC / 2019'),
      tv('lr', 'Шерлок / Sherlock / BBC / Rus, Eng / Полная версия'),
    ]);
    // only the two Sherlock releases are one series
    expect(items.map((x) => (x.kind === 'series' ? x.members.map((m) => m.hash).join('+') : x.tor.hash))).toEqual(['twd', 'bb', 'sh+lr', 'ke']);
  });

  it('series sharing only the year and the release details are not merged', () => {
    const A: Torrent = { hash: 'a', title: 'Первый сериал / First Show / 2024 / WEB-DL 1080p', category: 'tv', stat: 3, data: files(['S01E01.mkv']) };
    const B: Torrent = { hash: 'b', title: 'Второй сериал / Second Show / 2024 / WEB-DL 1080p', category: 'tv', stat: 3, data: files(['S01E01.mkv']) };
    const C: Torrent = { hash: 'c', title: 'Third Show / 2024 / WEB-DL 1080p', category: 'tv', stat: 3, data: files(['S01E01.mkv']) };
    const items = groupLibrary([A, B, C]);
    expect(items.map((x) => x.kind)).toEqual(['torrent', 'torrent', 'torrent']);
  });
});

describe('Library film card', () => {
  it('uses the saved title from an older release in every library view', async () => {
    serverList = [
      { ...M1, title: 'Quiet Signal (2024) 2160p' },
      { ...M2, title: 'Quiet Signal (2024) 1080p' },
    ];
    torrents.value = serverList;
    rememberMovie(M2.hash, { id: 7, title: 'Тихий сигнал', year: 2024 });
    resetMovieNames();

    mount();
    await flush();
    for (const view of ['large', 'small', 'list', 'compact'] as const) {
      act(() => updateSettings({ libraryView: view }));
      expect(cards()).toHaveLength(1);
      expect(cards()[0].querySelector('.m-card-title, .m-crow-title')?.textContent).toBe('Тихий сигнал');
    }
  });
});

describe('Library series card', () => {
  it('shows one card «Тёмная материя» with the seasons badge, in every view; the count never in the name', async () => {
    mount();
    await flush();
    expect(cards().length).toBe(4);
    const card = seriesCard()!;
    expect(card.querySelector('.m-card-title')!.textContent).toBe('Тёмная материя');
    expect(card.querySelector('.m-poster-foot')!.textContent).toBe('2 сезона · 4 серии');
    expect(card.querySelector('.m-badge')!.textContent).not.toBe('2 сезона');
    act(() => updateSettings({ libraryView: 'small' }));
    expect(seriesCard()!.querySelector('.m-card-title')!.textContent).toBe('Тёмная материя');
    for (const v of ['list', 'compact'] as const) {
      act(() => updateSettings({ libraryView: v }));
      expect(cards().length).toBe(4);
      // no poster badge in a row: the count is on the line beside the name
      expect(seriesCard()!.querySelector(v === 'list' ? '.m-card-title' : '.m-crow-title')!.textContent).toBe('Тёмная материя');
      expect(seriesCard()!.querySelector('.m-tile-meta')!.textContent).toBe('2 сезона · 4 серии');
    }
  });

  it('two releases of one season: «2 раздачи» on the badge only, not «· 2 раздачи» in the name', async () => {
    const R1: Torrent = { hash: 'r1', title: 'Повелитель духов / Spirit Lord [S01] 1080p WEB-DL', category: 'tv', stat: 3, torrent_size: GB, timestamp: 8, data: files(['S01E01.mkv']) };
    const R2: Torrent = { hash: 'r2', title: 'Повелитель духов / Spirit Lord [S01] 2160p WEB-DL', category: 'tv', stat: 3, torrent_size: GB, timestamp: 7, data: files(['S01E01.mkv']) };
    serverList = [R1, R2];
    torrents.value = [R1, R2];
    mount();
    await flush();
    const card = seriesCard()!;
    expect(card.querySelector('.m-card-title')!.textContent).toBe('Повелитель духов');
    expect(card.textContent).not.toContain('· 2 раздачи');
  });

  it('groups in «Сериалы» too, but not in «Фильмы»', async () => {
    mount();
    await flush();
    act(() => {
      libraryTab.value = 'tv';
    });
    expect(cards().length).toBe(2);
    expect(seriesCard()).toBeTruthy();
    act(() => {
      libraryTab.value = 'movie';
    });
    expect(cards().length).toBe(2);
    expect(seriesCard()).toBeNull();
  });

  it('a tap opens the series screen; a plain card opens the torrent screen', async () => {
    mount();
    await flush();
    tap(seriesCard()!);
    expect(currentRoute.value.name).toBe('series');
    resetTo({ name: 'library' });
    mount();
    await flush();
    const star = cards().find((c) => (c.textContent || '').indexOf('Starbound') >= 0)!;
    tap(star);
    expect(currentRoute.value).toEqual({ name: 'torrent', hash: 'st' });
  });

  it('selection: a series card selects all its torrents; deleting asks with the total count', async () => {
    mount();
    await flush();
    longPress(cards().find((c) => (c.textContent || '').indexOf('Starbound') >= 0)!);
    act(() => btn('Выбрать')!.click());
    tap(seriesCard()!);
    expect(el.querySelector('.m-select-count')!.textContent).toBe('Выбрано: 3');
    expect(seriesCard()!.getAttribute('aria-pressed')).toBe('true');
    act(() => btn('Удалить (3)')!.click());
    expect(confirmText()).toBe('Удалить 3 раздачи с сервера?');
    await acceptConfirm();
    await flush();
    expect(removeSpy.mock.calls.map((c: unknown[]) => c[0] as string).sort()).toEqual(['s1', 's2', 'st']);
  });

  it('a second tap on a selected series card clears all its torrents', async () => {
    mount();
    await flush();
    longPress(seriesCard()!);
    act(() => btn('Выбрать')!.click());
    expect(el.querySelector('.m-select-count')!.textContent).toBe('Выбрано: 2');
    tap(seriesCard()!);
    expect(el.querySelector('.m-select-count')!.textContent).toBe('Выбрано: 0');
  });

  it('the long-press menu: open, select, delete the series with its count', async () => {
    mount();
    await flush();
    longPress(seriesCard()!);
    const m = document.querySelector('.m-sheet') as HTMLElement;
    const labels = Array.from(m.querySelectorAll('button')).map((b) => (b.textContent || '').trim()).filter(Boolean);
    expect(labels).toEqual(expect.arrayContaining(['Открыть', 'Выбрать', 'Удалить сериал (2 раздачи)']));
    act(() => btn('Удалить сериал (2 раздачи)', m)!.click());
    expect(confirmText()).toBe('Удалить 2 раздачи с сервера?');
    await acceptConfirm();
    await flush();
    expect(removeSpy.mock.calls.map((c: unknown[]) => c[0] as string).sort()).toEqual(['s1', 's2']);
  });

  it('English: «2 seasons» on the badge and the menu item', async () => {
    applyLanguageSetting('en');
    mount();
    await flush();
    expect(seriesCard()!.querySelector('.m-card-title')!.textContent).toBe('Тёмная материя');
    expect(seriesCard()!.querySelector('.m-poster-foot')!.textContent).toBe('2 seasons · 4 episodes');
    longPress(seriesCard()!);
    expect(btn('Delete series (2 torrents)')).toBeTruthy();
  });
});

describe('Series screen', () => {
  function key(): string {
    return (groupLibrary(ALL).find((x) => x.kind === 'series') as SeriesGroup).key;
  }

  it('a chosen season does not repeat «N сезон» on every episode', () => {
    const a: Torrent = { hash: 'd2', title: 'Дискавери / Discovery [S02] 1080p', category: 'tv', stat: 3, timestamp: 1, data: files(['Discovery.S02E01.mkv']) };
    const b: Torrent = { hash: 'd3', title: 'Дискавери / Discovery [S03] 1080p', category: 'tv', stat: 3, timestamp: 2, data: files(['Discovery.S02E01.extra.mkv', 'Discovery.S03E01.mkv', 'Discovery.S03E02.mkv']) };
    serverList = [a, b];
    torrents.value = serverList;
    const k = (groupLibrary([a, b]).find((x) => x.kind === 'series') as SeriesGroup).key;
    navigate({ name: 'series', key: k, season: 3 });
    mount(<Series seriesKey={k} />);
    expect(el.querySelector('.m-chip.on')!.textContent).toBe('Сезон 3');
    const names = Array.from(el.querySelectorAll('.m-ep-name')).map((n) => (n.textContent || '').trim());
    expect(names.length).toBeGreaterThan(0);
    expect(names.join(' ')).not.toContain('сезон');
  });

  it('season chips; the newest season is chosen; a chip shows its release and episodes on the same screen', async () => {
    navigate({ name: 'series', key: key() });
    mount(<Series seriesKey={key()} />);
    const chips = Array.from(el.querySelectorAll('.m-chip')).map((c) => c.textContent);
    expect(chips).toEqual(['Сезон 1', 'Сезон 2']);
    expect(el.querySelector('.m-chip.on')!.textContent).toBe('Сезон 2');
    expect(el.querySelector('[data-release-switch]')!.getAttribute('data-hash')).toBe('s2');
    expect(el.querySelector('.m-series-title')!.textContent).toBe('Тёмная материя');
    expect(el.textContent).toContain('2 сезона');
    act(() => (el.querySelectorAll('.m-chip')[0] as HTMLElement).click());
    const line = el.querySelector('[data-release-switch]')!;
    expect(line.getAttribute('data-hash')).toBe('s1');
    expect(line.textContent).toContain('4,0 ГБ');
    // its episodes right here, no extra screen
    expect(el.querySelectorAll('.m-ep').length).toBeGreaterThan(0);
    expect(currentRoute.value.name).toBe('series');
  });

  it('opens on the season watched last and offers to continue there: on the TV with one, else on the phone', async () => {
    saveProgress('s1', 2, 300, 1200);
    navigate({ name: 'series', key: key() });
    mount(<Series seriesKey={key()} />);
    expect(el.querySelector('.m-chip.on')!.textContent).toBe('Сезон 1');
    const main = el.querySelector('[data-code="P26.5"]')!;
    expect(main.getAttribute('data-main')).toBe('phone');
    expect(main.textContent).toContain('Продолжить S01E02');
    expect(main.textContent).toContain('на телефоне');
    expect(el.querySelector('[data-code="P26.6"]')!.textContent).toBe('На ТВ');
    expect(el.querySelector('.m-ep .m-bar-fill')).toBeTruthy();
    act(() => render(null, el));
    saveTv({ ip: '192.168.1.5', name: 'LG' });
    mount(<Series seriesKey={key()} />);
    expect(el.querySelector('[data-main="tv"]')!.textContent).toContain('на ТВ');
    expect(el.querySelector('[data-where="phone"]')!.textContent).toBe('на телефоне');
    expect(el.querySelector('[data-code="P26.6"]')).toBeNull();
  });

  it('a saved TV is the main target: «Смотреть на ТВ», episode taps included; the tail holds skip and monitoring', async () => {
    const version = vi.spyOn(tvClient, 'ompVersionOnTv').mockResolvedValue('9.9.9');
    const phone = vi.spyOn(watchHere, 'playOnPhone').mockResolvedValue();
    try {
      saveTv({ ip: '192.168.1.5', name: 'LG' });
      navigate({ name: 'series', key: key() });
      mount(<Series seriesKey={key()} />);
      const main = el.querySelector('[data-main="tv"]')!;
      expect(main.querySelector('.m-btn-title')!.textContent).toBe('Смотреть на ТВ');
      expect(main.querySelector('.m-btn-sub')!.textContent).toBe('S02E01');
      expect(el.querySelector('[data-where="phone"]')!.textContent).toBe('на телефоне');
      const ep = el.querySelector('.m-ep')!;
      const tail = el.querySelector('[data-series-tail]')!;
      expect(ep.compareDocumentPosition(tail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(tail.querySelector('[data-block="skip"]')).toBeTruthy();
      expect(tail.querySelector('[data-block="monitoring"]')).toBeTruthy();
      expect(tail.textContent || '').not.toContain('Найти в лучшем');
      act(() => (ep as HTMLElement).click());
      await flush();
      expect(version).toHaveBeenCalled();
      expect(phone).not.toHaveBeenCalled();
      act(() => render(null, el));
      forgetTv('192.168.1.5');
      version.mockClear();
      mount(<Series seriesKey={key()} />);
      act(() => (el.querySelector('.m-ep') as HTMLElement).click());
      await flush();
      expect(phone).toHaveBeenCalled();
      expect(version).not.toHaveBeenCalled();
    } finally {
      version.mockRestore();
      phone.mockRestore();
    }
  });

  it('a series gone from the library says so', () => {
    navigate({ name: 'series', key: 'nothing here' });
    mount(<Series seriesKey="nothing here" />);
    expect(el.textContent).toContain('Этого сериала больше нет');
  });

  describe('«Озвучка»', () => {
    const withDub = (tor: Torrent, a: object): Torrent => ({ ...tor, data: JSON.stringify({ ...JSON.parse(tor.data!), omp: { v: 1, h: [], a } }) });
    let sets: { hash: string; data: string }[];
    beforeEach(() => {
      sets = [];
      resetTorrentWrites();
      vi.spyOn(TorrServerClient.prototype, 'setData').mockImplementation(async (t: { hash: string }, data: string) => {
        sets.push({ hash: t.hash, data });
        serverList = serverList.map((x) => (x.hash === t.hash ? { ...x, data } : x));
      });
    });
    const value = () => (el.querySelector('[data-dub-value]')!.textContent || '').trim();
    const choices = () => Array.from(el.querySelectorAll('[data-dub-choice]')).map((b) => (b.textContent || '').trim());

    it('shows the channels with the dub («HDRezka · 5.1»)', async () => {
      const s1 = withDub(S1, { at: 5, l: 'HDRezka', g: 'ru', c: '5.1', k: [{ l: 'HDRezka', g: 'ru', c: '5.1' }, { l: 'LostFilm', g: 'ru', c: '2.0' }] });
      serverList = [s1, S2, STAR, M1, M2];
      torrents.value = serverList;
      navigate({ name: 'series', key: key() });
      mount(<Series seriesKey={key()} />);
      expect(value()).toBe('HDRezka · 5.1');
      act(() => btn('Сменить', el.querySelector('[data-series-dub]')!)!.click());
      expect(choices()).toEqual(['HDRezka · 5.1 · Русский', 'LostFilm · стерео · Русский', 'По умолчанию (сбросить)']);
    });

    it('«по умолчанию» when nothing is remembered; «Сменить» asks for tracks and leaves the hint closed', async () => {
      const status = vi.spyOn(TorrServerClient.prototype, 'ffprobeAvailable').mockResolvedValue(false);
      navigate({ name: 'series', key: key() });
      mount(<Series seriesKey={key()} />);
      expect(value()).toBe('по умолчанию');
      act(() => btn('Сменить', el.querySelector('[data-series-dub]')!)!.click());
      await flush();
      expect(el.querySelector('[data-dub-note]')).toBeNull();
      expect(el.textContent).toContain('Дорожки будут доступны после запуска');
      expect(choices()).toEqual([]);
      act(() => (el.querySelector('[data-dub-retry]') as HTMLElement).click());
      await flush();
      expect(status.mock.calls.length).toBeGreaterThanOrEqual(2);
      const about = el.querySelector('button[aria-label*="общая для ТВ и телефона"]') as HTMLElement;
      act(() => about.click());
      expect(el.querySelector('[data-dub-note]')!.textContent).toContain('общая для ТВ и телефона');
      act(() => about.click());
      expect(el.querySelector('[data-dub-note]')).toBeNull();
      act(() => btn('Скрыть')!.click());
      expect(btn('Сменить')).toBeTruthy();
    });

    it('«Сменить» loads studios from ffprobe and remembers the pick', async () => {
      vi.spyOn(TorrServerClient.prototype, 'ffprobeAvailable').mockResolvedValue(true);
      const probed = vi.spyOn(TorrServerClient.prototype, 'probe').mockResolvedValue({
        streams: [
          { index: 1, codec_type: 'audio', codec_name: 'ac3', channels: 6, tags: { title: 'LostFilm', language: 'rus' } },
          { index: 2, codec_type: 'audio', codec_name: 'aac', channels: 2, tags: { title: 'HDRezka', language: 'rus' } },
        ],
      });
      navigate({ name: 'series', key: key() });
      mount(<Series seriesKey={key()} />);
      act(() => btn('Сменить', el.querySelector('[data-series-dub]')!)!.click());
      await flush();
      expect(el.querySelector('[data-dub-note]')).toBeNull();
      expect(choices()).toEqual(['LostFilm · 5.1 · Русский', 'HDRezka · стерео · Русский']);
      expect(probed).toHaveBeenCalled();
      await act(async () => {
        (el.querySelector('[data-dub-choice="k0"]') as HTMLElement).click();
        for (let i = 0; i < 40; i++) await Promise.resolve();
      });
      expect(sets.length).toBeGreaterThan(0);
      expect(value()).toBe('LostFilm');
      expect(JSON.parse(sets[0].data).omp.a).toMatchObject({ l: 'LostFilm', g: 'ru', c: '5.1' });
    });

    it('shows the dub picked on the TV for any season, switches to another seen one and resets', async () => {
      const s1 = withDub(S1, { at: 5, l: 'LostFilm', g: 'ru', k: [{ l: 'LostFilm', g: 'ru' }, { l: 'HDrezka Studio', g: 'ru' }] });
      serverList = [s1, S2, STAR, M1, M2];
      torrents.value = serverList;
      navigate({ name: 'series', key: key() });
      mount(<Series seriesKey={key()} />);
      expect(value()).toBe('LostFilm');
      act(() => btn('Сменить', el.querySelector('[data-series-dub]')!)!.click());
      expect(choices()).toEqual(['LostFilm · Русский', 'HDrezka Studio · Русский', 'По умолчанию (сбросить)']);
      expect(el.querySelector('[data-dub-choice].on')!.textContent).toBe('LostFilm · Русский');
      act(() => (el.querySelector('[data-dub-choice="k1"]') as HTMLElement).click());
      await flush();
      expect(sets.map((x) => x.hash)).toEqual(['s1']);
      expect(JSON.parse(sets[0].data).omp.a).toMatchObject({ l: 'HDrezka Studio', g: 'ru' });
      // the rest of the torrent's data stays
      expect(JSON.parse(sets[0].data).TorrServer.Files).toHaveLength(2);
      expect(value()).toBe('HDrezka Studio');
      act(() => btn('Сменить', el.querySelector('[data-series-dub]')!)!.click());
      act(() => (el.querySelector('[data-dub-choice="reset"]') as HTMLElement).click());
      await flush();
      expect(JSON.parse(sets[1].data).omp.a.l).toBeUndefined();
      expect(value()).toBe('по умолчанию');
    });
  });
});
