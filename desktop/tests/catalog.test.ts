import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-ignore node builtin, no @types/node in this project
import { existsSync, readFileSync } from 'node:fs';
import { setTorrServerTransport, TorrServerClient } from '../../src/api/torrserver';
import { createBridge, type BridgeTransport } from '../src/platform/bridge';
import { createDesktopNative, rawPlugin } from '../src/platform/native';

function transportWith(calls: Array<{ command: string; args?: Record<string, unknown> }>, handler?: BridgeTransport): BridgeTransport {
  return async (command, args) => {
    calls.push({ command, args });
    if (handler) return handler(command, args);
    return { status: 'ready' };
  };
}

describe('desktop native catalog adapter', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    setTorrServerTransport(null);
    delete (globalThis as { __DESKTOP__?: boolean }).__DESKTOP__;
  });

  it('provides the shared catalog dependencies without Capacitor', async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
    const desktop = createDesktopNative(createBridge(transportWith(calls, async (command) => {
      if (command === 'server_status') return { mode: 'embedded', origin: 'http://127.0.0.1:8090', status: 'ready' };
      return { mode: 'embedded', origin: 'http://127.0.0.1:8090', status: 'ready' };
    })));

    expect(desktop.nativeBilling).toBeNull();
    expect(rawPlugin()).toBeNull();
    expect(typeof desktop.sourceHttp.get).toBe('function');
    expect(typeof desktop.secrets.get).toBe('function');
    await expect(desktop.native.localServerInfo()).resolves.toMatchObject({ supported: true, running: true });
  });

  it('provides phone identity to shared library screens', async () => {
    const desktop = createDesktopNative(createBridge(async () => ({})));

    await expect(desktop.native.phoneIdentity()).resolves.toEqual({ name: 'OMP Desktop', model: '' });
    await expect(desktop.native.phoneName()).resolves.toBe('OMP Desktop');
  });

  it('uses loopback for embedded and preserves an external origin', async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
    const desktop = createDesktopNative(createBridge(transportWith(calls, async (command) => {
      if (command === 'server_start') return { mode: 'embedded', origin: 'http://127.0.0.1:8090', status: 'ready' };
      return { mode: 'external', origin: 'https://example.com', status: 'ready' };
    })));

    await desktop.native.startLocalServer();
    await desktop.serverApi.serverStart({ mode: 'external', origin: 'https://example.com/settings?token=secret' });

    // Indexed assertions would break on every new bridge call, and the adapter now also asks the
    // Rust side for the pin of this platform; the contract here is what server_start received.
    const starts = calls.filter((c) => c.command === 'server_start').map((c) => c.args);
    expect(starts).toEqual([
      { request: { mode: 'embedded', origin: 'http://127.0.0.1:8090' } },
      { request: { mode: 'external', origin: 'https://example.com' } },
    ]);
  });

  it('returns native HTTP errors without exposing request secrets', async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
    const desktop = createDesktopNative(createBridge(transportWith(calls, async () => ({
      status: 401,
      url: 'https://example.com/private',
      text: 'denied',
    }))));

    const response = await desktop.sourceHttp.get('https://example.com/private', {
      headers: { Authorization: 'Basic secret-value' },
    });

    expect(response.status).toBe(401);
    expect(response.text).toBe('denied');
    expect(calls[0].command).toBe('native_http');

    const failing = createDesktopNative(createBridge(async () => {
      throw new Error('HTTP request failed');
    }));
    const error = await failing.sourceHttp.get('https://example.com/private', {
      headers: { Authorization: 'Basic secret-value' },
    }).catch((reason: unknown) => reason as Error);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain('secret-value');
  });

  it('stores source secrets without logging their values', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const desktop = createDesktopNative(createBridge(async () => ({})));

    await desktop.secrets.set('tracker', 'secret-value');
    await expect(desktop.secrets.get('tracker')).resolves.toBe('secret-value');
    await desktop.secrets.delete('tracker');
    await expect(desktop.secrets.get('tracker')).resolves.toBeNull();

    const output = [...log.mock.calls, ...error.mock.calls].flat().join(' ');
    expect(output).not.toContain('secret-value');
  });

  it('tracks the installed binary separately from the running process', async () => {
    const desktop = createDesktopNative(createBridge(async (command) => {
      if (command === 'server_status') return { mode: 'embedded', origin: 'http://127.0.0.1:8090', status: 'stopped' };
      if (command === 'server_binary_installed') return true;
      return {};
    }));

    await expect(desktop.native.localServerInfo()).resolves.toMatchObject({ running: false, binary: 'ready' });
  });

  it('reports the pin of this platform, not the Windows one', async () => {
    // macOS and Linux pin a different TorrServer build than Windows, so the UI must show what the
    // Rust side actually serves for the current target.
    const desktop = createDesktopNative(createBridge(async (command) => {
      if (command === 'server_status') return { mode: 'embedded', origin: 'http://127.0.0.1:8090', status: 'stopped' };
      if (command === 'server_binary_installed') return true;
      if (command === 'server_pin_version') return 'MatriX.150';
      return {};
    }));
    await expect(desktop.native.localServerInfo()).resolves.toMatchObject({ pinVersion: 'MatriX.150' });
  });

  it('keeps the built-in pin when the Rust side is absent', async () => {
    // Read the fallback from the adapter source: scripts/torrserver-bump.mjs rewrites that literal on
    // every TorrServer update and does not touch this test, so a hard-coded expectation would make the
    // next bump fail npm test. Both spellings are tried because desktop/package.json runs vitest from
    // desktop/ and the CI job runs it from the repository root.
    const fromRoot = 'desktop/src/platform/native.ts';
    const fromDesktop = 'src/platform/native.ts';
    const source = readFileSync(existsSync(fromRoot) ? fromRoot : fromDesktop, 'utf8');
    const fallback = source.match(/pinVersion: '(MatriX\.[0-9.]+)'/)?.[1];
    expect(fallback).toBeTruthy();
    const desktop = createDesktopNative(createBridge(async (command) => {
      if (command === 'server_status') return { mode: 'embedded', origin: 'http://127.0.0.1:8090', status: 'stopped' };
      if (command === 'server_binary_installed') return false;
      if (command === 'server_pin_version') throw new Error('not bound');
      return {};
    }));
    await expect(desktop.native.localServerInfo()).resolves.toMatchObject({ pinVersion: fallback });
  });

  it('reads server state even when the pin lookup never answers', async () => {
    // Without the bounded wait on the read path this promise never settles, so autostart and every
    // post-operation refresh would stall behind metadata that is only used for a label.
    const desktop = createDesktopNative(createBridge(async (command) => {
      if (command === 'server_pin_version') return new Promise(() => undefined);
      if (command === 'server_binary_installed') return true;
      return { mode: 'embedded', origin: 'http://127.0.0.1:8090', status: 'ready' };
    }));
    const info = await Promise.race([
      desktop.native.localServerInfo(),
      new Promise<'stalled'>((resolve) => setTimeout(() => resolve('stalled'), 1500)),
    ]);
    expect(info).not.toBe('stalled');
    if (info === 'stalled') return;
    expect(info.running).toBe(true);
    expect(info.binary).toBe('ready');
  });

  it('starts the server without waiting for the optional pin lookup', async () => {
    // The pin is metadata. If the bridge hangs on it, a state-changing call must still report the
    // started server and emit its event, instead of leaving the caller without either.
    let releaseStart!: (value: unknown) => void;
    const started = new Promise((resolve) => {
      releaseStart = resolve;
    });
    const desktop = createDesktopNative(createBridge(async (command) => {
      if (command === 'server_start') return started;
      if (command === 'server_pin_version') return new Promise(() => undefined);
      return {};
    }));
    let info: unknown;
    void desktop.native.startLocalServer().then((value) => {
      info = value;
    });
    await Promise.resolve();
    releaseStart({ mode: 'embedded', origin: 'http://127.0.0.1:8090', status: 'ready' });
    await expect.poll(() => info, { timeout: 1000 }).toMatchObject({ running: true, binary: 'ready' });
  });

  it('routes TorrServer HTTP requests through the desktop transport', async () => {
    (globalThis as { __DESKTOP__?: boolean }).__DESKTOP__ = true;
    const send = vi.fn(async () => ({ status: 200, base64: btoa('MatriX.test') }));
    setTorrServerTransport({ send });

    const client = new TorrServerClient({ url: 'http://127.0.0.1:8090' });
    await expect(client.echo()).resolves.toBe('MatriX.test');
    expect(send).toHaveBeenCalledWith('http://127.0.0.1:8090/echo', expect.objectContaining({ method: 'GET' }));
  });
});
