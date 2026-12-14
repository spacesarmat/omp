import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { render, h } from 'preact';
import { act } from 'preact/test-utils';
import { init } from '@noriginmedia/norigin-spatial-navigation';

// The store flag is baked at build time; here a hoisted mutable cell stands in for it so one file can test both
// the store build (public search off) and the regular build (unchanged). Components read it at render/call time.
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

import { tvLibraryTabs } from '../../src/lib/libraryView';
import { TopBar } from '../../src/ui/TopBar';
import { AdvancedSettingsScreen, SettingsScreen } from '../../src/screens/Settings';
import { canUpgrade } from '../../src/ui/BetterDialog';
import { checkForUpdate } from '../../src/store/updates';
import { servers, activeServerId, addServer, setActiveServer } from '../../src/store/servers';
import { torrents } from '../../src/store/library';
import { mockFetch } from '../helpers/fetchMock';

const FILM = { hash: 'f'.repeat(40), title: 'Северный ветер (2026) WEB-DL 1080p', category: 'movie' } as any;

beforeAll(() => {
  init({ debug: false, visualDebug: false });
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  flag.store = false;
  localStorage.clear();
  servers.value = [];
  activeServerId.value = null;
  document.body.innerHTML = '';
  mockFetch(() => ({ body: '[]' }));
  const a = addServer({ url: '10.0.0.2' });
  setActiveServer(a.id);
  torrents.value = [{ hash: 'a1', title: 'Alpha movie', timestamp: 2 }] as any;
});
afterEach(() => {
  flag.store = false;
  Array.from(document.body.children).forEach((c) => render(null, c));
  document.body.innerHTML = '';
});

function mount(node: preact.ComponentChild): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(node, host));
  return host;
}
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });

const topBar = () =>
  h(TopBar, {
    tab: 'all',
    onTab: () => {},
    view: 'large',
    sort: 'new',
    searchOpen: false,
    onSearch: () => {},
    onView: () => {},
    onSort: () => {},
    onFocused: () => {},
  });

describe('store build: public search and discovery are off', () => {
  it('library tabs drop «Обзор» and «Новое», keep history and categories', () => {
    flag.store = true;
    const ids = tvLibraryTabs().map((t) => t.id);
    expect(ids).not.toContain('discover');
    expect(ids).not.toContain('news');
    expect(ids).toContain('history');
    expect(ids).toContain('all');
  });

  it('top bar has no «find a release» button, keeps local search and playlist', async () => {
    flag.store = true;
    const host = mount(topBar());
    await flush();
    expect(host.querySelector('[data-fk="lib-btn-add"]')).toBeNull();
    const search = host.querySelector('[data-fk="lib-btn-search"]');
    expect(search).toBeTruthy();
    expect(search!.getAttribute('aria-label')).toBe('Поиск');
    expect(host.textContent).not.toContain('Найти раздачу');
    expect(host.querySelector('[data-fk="lib-btn-playlist"]')).toBeTruthy();
  });

  it('settings hide the search section (sources, live seeds, help rank)', async () => {
    flag.store = true;
    const host = mount(h(SettingsScreen, {}));
    await flush();
    expect(host.querySelector('[data-fk="set-sources"]')).toBeNull();
    expect(host.querySelector('[data-fk="set-live-seeds"]')).toBeNull();
    expect(host.querySelector('[data-fk="set-help-rank"]')).toBeNull();
    // playback/server settings stay
    expect(host.querySelector('[data-fk="set-server"]')).toBeTruthy();
  });

  it('settings hide the sideload update path (check, update, Homebrew repo)', async () => {
    flag.store = true;
    const host = mount(h(SettingsScreen, {}));
    await flush();
    expect(host.querySelector('[data-fk="set-update-check"]')).toBeNull();
    expect(host.querySelector('[data-fk="set-update"]')).toBeNull();
    expect(host.querySelector('[data-fk="set-addHbRepo"]')).toBeNull();
    expect(host.querySelector('[data-fk="set-devmode-extend"]')).toBeNull();
    // help and advanced stay
    expect(host.querySelector('[data-fk="set-faq"]')).toBeTruthy();
    expect(host.querySelector('[data-fk="set-advanced"]')).toBeTruthy();
  });

  it('advanced settings keep diagnostics opt-in and say it starts off', async () => {
    flag.store = true;
    const host = mount(h(AdvancedSettingsScreen, {}));
    await flush();
    expect(host.querySelector('[data-fk="adv-diagnostics"]')).toBeTruthy();
    expect(host.textContent).toContain('Выключено, пока вы сами не включите');
    expect(host.textContent).toContain('названия медиа');
    expect(host.textContent).not.toContain('Можно выключить');
  });

  it('no better-quality upgrade search', () => {
    flag.store = true;
    expect(canUpgrade(FILM, [])).toBe(false);
  });

  it('update check reports latest without touching the sideload feed', async () => {
    flag.store = true;
    expect(await checkForUpdate({ manual: true })).toBe('latest');
  });
});

describe('regular build: unchanged', () => {
  it('library tabs keep «Обзор» and «Новое»', () => {
    const ids = tvLibraryTabs().map((t) => t.id);
    expect(ids).toContain('discover');
    expect(ids).toContain('news');
  });

  it('top bar keeps the «find a release» button', async () => {
    const host = mount(topBar());
    await flush();
    expect(host.querySelector('[data-fk="lib-btn-add"]')).toBeTruthy();
  });

  it('settings keep the search section', async () => {
    const host = mount(h(SettingsScreen, {}));
    await flush();
    expect(host.querySelector('[data-fk="set-sources"]')).toBeTruthy();
    expect(host.querySelector('[data-fk="set-live-seeds"]')).toBeTruthy();
  });

  it('settings keep the update path', async () => {
    const host = mount(h(SettingsScreen, {}));
    await flush();
    expect(host.querySelector('[data-fk="set-update-check"]')).toBeTruthy();
    expect(host.querySelector('[data-fk="set-update"]')).toBeTruthy();
    expect(host.querySelector('[data-fk="set-devmode-extend"]')).toBeTruthy();
  });

  it('advanced settings keep the sideload diagnostics hint', async () => {
    const host = mount(h(AdvancedSettingsScreen, {}));
    await flush();
    expect(host.textContent).toContain('Можно выключить');
  });

  it('better-quality upgrade search is offered for a film', () => {
    expect(canUpgrade(FILM, [])).toBe(true);
  });
});