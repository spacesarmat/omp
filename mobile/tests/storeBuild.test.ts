// The phone store build (RuStore): no tab and no route whose purpose is to look for other people's releases.
// The flag is baked at build time, so a hoisted cell stands in for it here, as in tests/ui/storeMode.test.tsx.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const flag = vi.hoisted(() => ({ store: false }));
const HIDDEN = ['add', 'title', 'person', 'seasonCard', 'series', 'news', 'subFindings', 'monitor', 'sources', 'sourceSite', 'flaresolverr', 'localServer', 'install', 'audiobookSearch'];
vi.mock('../../src/storeMode', () => ({
  get STORE_BUILD() {
    return flag.store;
  },
  publicSearchEnabled: () => !flag.store,
  storeHiddenRoute: (name: string) => flag.store && HIDDEN.indexOf(name) >= 0,
}));

import { visibleTabIds } from '../src/ui/NavBar';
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

  it('hides the search and news tabs in the store build', () => {
    flag.store = true;
    expect(visibleTabIds()).toEqual(['library', 'settings']);
  });

  it('still offers the remote once a TV is paired', () => {
    flag.store = true;
    tvs.value = [{ ip: '192.168.1.20', name: 'LG', kind: 'lg', port: 8088 } as never];
    activeTvIp.value = '192.168.1.20';
    expect(visibleTabIds()).toEqual(['library', 'remote', 'settings']);
  });
});
