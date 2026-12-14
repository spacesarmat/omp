// The phone store build (RuStore): no tab and no route whose purpose is to look for other people's releases.
// The flag is baked at build time, so a hoisted cell stands in for it here, as in tests/ui/storeMode.test.tsx.
// The closed-route list is taken from src/storeMode itself, so this file cannot drift away from the build.
import { describe, it, expect, afterEach, vi } from 'vitest';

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

import { visibleTabIds } from '../src/ui/NavBar';
import { storeHiddenRoute, STORE_HIDDEN_ROUTES } from '../../src/storeMode';
import { activeTvIp, tvs } from '../src/tv/tvStore';

describe('phone store build', () => {
  afterEach(() => {
    flag.store = false;
    tvs.value = [];
    activeTvIp.value = null;
  });

  it('keeps search and news in a regular build', () => {
    flag.store = false;
    expect(visibleTabIds()).toEqual(['library', 'news', 'add', 'settings']);
  });

  it('hides the news tab and keeps the own-library search in the store build', () => {
    flag.store = true;
    // «Поиск» stays: in this build it searches the user's own server (Add is locked to the «Мои» scope);
    // «Новости» goes: subscriptions are scheduled tracker searches
    expect(visibleTabIds()).toEqual(['library', 'add', 'settings']);
  });

  it('still offers the remote once a TV is paired', () => {
    flag.store = true;
    tvs.value = [{ ip: '192.168.1.20', name: 'LG', kind: 'lg', port: 8088 } as never];
    activeTvIp.value = '192.168.1.20';
    expect(visibleTabIds()).toEqual(['library', 'add', 'remote', 'settings']);
  });

  it('closes discovery and trackers, but not the screens of the user\'s own media', () => {
    flag.store = true;
    // a saved series and the own-library search are how one plays what one owns: they stay open and are gated
    // inside (Series hides «В лучшем качестве», Add keeps only the «Мои» scope)
    expect(storeHiddenRoute('series')).toBe(false);
    expect(storeHiddenRoute('add')).toBe(false);
    for (const name of ['title', 'person', 'seasonCard', 'sources', 'news', 'monitor', 'install', 'localServer']) {
      expect(STORE_HIDDEN_ROUTES, name).toContain(name);
      expect(storeHiddenRoute(name), name).toBe(true);
    }
  });

  it('opens every screen in a regular build', () => {
    flag.store = false;
    for (const name of STORE_HIDDEN_ROUTES) expect(storeHiddenRoute(name), name).toBe(false);
  });
});
