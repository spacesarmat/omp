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

import { Add, resetAddSearch, resetSearchScope } from '../src/screens/Add';
import { catalogMode, setCatalogMode } from '../src/catalog/phoneCatalog';
import { monitorNative } from '../src/monitor/native';
import { applySchedule } from '../src/monitor/ui';
import { checkLocalServerUpdate, localUpdatePrompt, setLocalServerDeps } from '../src/server/localServer';
import { checkComponentUpdates, componentPrompt } from '../../src/store/componentUpdates';
import { addServer, setActiveServer, servers } from '../../src/store/servers';
import { torrents } from '../../src/store/library';
import { HOST_NAME, type HostPort } from '../src/monitor/host';

async function flush() {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
}

let el: HTMLElement;

function mountAdd() {
  document.body.innerHTML = '<div id="app"></div>';
  el = document.getElementById('app')!;
  act(() => render(<Add />, el));
}

const server = 'http://192.168.1.30:8090';

describe('store build gates', () => {
  beforeEach(() => {
    flag.store = true;
    addServer({ url: server, name: 'TS' });
    setActiveServer(server);
    torrents.value = [
      {
        Hash: 'a'.repeat(40),
        Name: 'Dune 2021 2160p',
        Size: 1e10,
        BytesSent: 0,
        Uploaded: 0,
        Progress: 100,
        Status: 'Running',
        FileStats: [],
      } as never,
    ];
  });

  afterEach(() => {
    flag.store = false;
    servers.value = [];
    torrents.value = [];
    resetAddSearch();
    resetSearchScope();
    setCatalogMode('mine');
    document.body.innerHTML = '';
    delete (window as unknown as { [HOST_NAME]?: HostPort })[HOST_NAME];
  });

  it('keeps the own-library search and closes the tracker tabs of the add screen', async () => {
    mountAdd();
    await flush();
    // the «Мои / Обзор / Источники» switch is not offered at all
    expect(el.querySelectorAll('[data-scope]').length).toBe(0);
    const field = el.querySelector('input[type="search"]') as HTMLInputElement;
    act(() => {
      field.value = 'Dune';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    // the own library is searched, and nothing offers to continue in the catalog or on trackers
    expect(el.querySelector('[data-search-mine="list"], [data-search-mine="none"]')).not.toBeNull();
    expect(el.querySelectorAll('[data-search-to]').length).toBe(0);
    expect(el.querySelector('[data-magnet-block]')).toBeNull();
  });

  it('does not let the catalog mode leave «Мои»', () => {
    setCatalogMode('discover');
    expect(catalogMode.value).toBe('mine');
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

  it('does not run the phone search server for the TV', async () => {
    const { tvSearchOn, setTvSearch } = await import('../src/tv/phoneRpc');
    const { tvs } = await import('../src/tv/tvStore');
    const { native } = await import('../src/platform/native');
    tvs.value = [{ ip: '192.168.1.20', name: 'LG', kind: 'lg', port: 8088 } as never];
    // an LG is saved, which normally turns the service on by default
    expect(tvSearchOn.value).toBe(false);
    const asked: boolean[] = [];
    const n = native as unknown as { rpcSetEnabled(on: boolean): Promise<never> };
    const was = n.rpcSetEnabled;
    n.rpcSetEnabled = (on: boolean) => {
      asked.push(on);
      return Promise.reject(new Error('no android'));
    };
    try {
      await setTvSearch(true);
    } finally {
      n.rpcSetEnabled = was;
      tvs.value = [];
    }
    expect(asked).toEqual([]);
  });

  it('hides the TV search switch from the settings', async () => {
    const { Settings } = await import('../src/screens/Settings');
    document.body.innerHTML = '<div id="app"></div>';
    el = document.getElementById('app')!;
    act(() => render(<Settings />, el));
    await flush();
    expect(el.querySelectorAll('.m-set-row').length).toBeGreaterThan(0);
    expect(el.querySelector('[data-row="tv-search-service"]')).toBeNull();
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
    // the remote and the ad hiding keep working
    expect(await handler.dispatch('ompSubscribed', {})).toEqual({ subscribed: false });
  });
});
