import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { scanPairQr, pairFromRaw, setQrScanner, scanUnavailable, notOmpQr, scanPrepareFailed } from '../src/platform/qr';
import { runBack } from '../src/ui/backStack';

// jsQR is mocked through a hoisted holder so each test controls what a frame decodes to.
const h = vi.hoisted(() => ({ impl: (() => null) as (...a: unknown[]) => unknown }));
vi.mock('jsqr', () => ({ default: (...args: unknown[]) => h.impl(...args) }));

const OMP_URI =
  'https://omp-player.online/pair?v=1&url=' + encodeURIComponent('http://192.168.1.5:8090') + '&name=TV#user=and&password=secret';

const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const origPlay = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'play');
const origGetContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext');
const origRaf = (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
const origCancelRaf = (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;

let stopSpy: ReturnType<typeof vi.fn>;
let pendingRaf: (() => void) | null;

function stubCamera(opts?: { playFail?: boolean }): void {
  stopSpy = vi.fn();
  pendingRaf = null;
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: stopSpy }] } as unknown as MediaStream) },
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: opts?.playFail ? () => Promise.reject(new Error('nope')) : () => Promise.resolve(),
  });
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ drawImage: () => {}, getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) }),
  });
  (globalThis as { requestAnimationFrame: unknown }).requestAnimationFrame = (cb: () => void) => { pendingRaf = cb; return 1; };
  (globalThis as { cancelAnimationFrame: unknown }).cancelAnimationFrame = () => { pendingRaf = null; };
}
function restore(): void {
  if (origMediaDevices) Object.defineProperty(navigator, 'mediaDevices', origMediaDevices); else delete (navigator as { mediaDevices?: unknown }).mediaDevices;
  if (origPlay) Object.defineProperty(HTMLMediaElement.prototype, 'play', origPlay);
  if (origGetContext) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', origGetContext);
  (globalThis as { requestAnimationFrame: unknown }).requestAnimationFrame = origRaf;
  (globalThis as { cancelAnimationFrame: unknown }).cancelAnimationFrame = origCancelRaf;
}

/** Starts a scan and returns a wrapper that never leaves an unhandled rejection, plus a microtask drain. */
async function start(): Promise<{ wrapped: Promise<unknown> }> {
  const p = scanPairQr();
  const wrapped = Promise.race([
    p.then((v) => ({ ok: v }), (e: unknown) => ({ err: e instanceof Error ? e.message : String(e) })),
    new Promise((r) => setTimeout(() => r('TIMEOUT'), 50)),
  ]);
  await new Promise((r) => setTimeout(r, 0)); // let getUserMedia().then -> play().then -> onFrame run
  return { wrapped };
}
function giveFrameSize(): void {
  const v = document.querySelector('video') as HTMLVideoElement | null;
  if (!v) throw new Error('no video element');
  Object.defineProperty(v, 'videoWidth', { value: 640, configurable: true });
  Object.defineProperty(v, 'videoHeight', { value: 480, configurable: true });
}
function overlayGone(): boolean {
  return !document.querySelector('dialog') && !document.querySelector('video');
}
const settle = (w: Promise<unknown>, ms = 100): Promise<unknown> => Promise.race([w, new Promise((r) => setTimeout(() => r('TIMEOUT'), ms))]);

beforeEach(() => { setQrScanner(null); h.impl = () => null; });
afterEach(() => { vi.useRealTimers(); restore(); setQrScanner(null); document.body.innerHTML = ''; });

describe('pairFromRaw', () => {
  it('parses a valid OMP pairing uri into pairing data', () => {
    const d = pairFromRaw(OMP_URI);
    expect(d.url).toBe('http://192.168.1.5:8090');
    expect(d.name).toBe('TV');
    expect(d.user).toBe('and');
    expect(d.password).toBe('secret');
  });
  it('rejects a foreign code with the not-OMP message', () => {
    expect(() => pairFromRaw('https://example.com/other')).toThrow(notOmpQr());
  });
});

describe('scanPairQr guards', () => {
  it('uses the override when one is set', async () => {
    const fake = { url: 'http://tv' };
    setQrScanner(async () => fake);
    expect(await scanPairQr()).toBe(fake);
  });
  it('rejects as unavailable when the camera API is missing', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    const { wrapped } = await start();
    expect(await wrapped).toEqual({ err: scanUnavailable() });
  });
  it('rejects as unavailable when getUserMedia is denied', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => Promise.reject(new Error('NotAllowedError')) } });
    const { wrapped } = await start();
    expect(await wrapped).toEqual({ err: scanUnavailable() });
  });
});

describe('scanPairQr camera overlay', () => {
  it('decodes a QR frame, resolves pairing data, then cleans up', async () => {
    stubCamera();
    h.impl = () => ({ data: OMP_URI });
    const { wrapped } = await start();
    giveFrameSize();
    pendingRaf!();
    const r = await settle(wrapped);
    expect(r).toMatchObject({ ok: { url: 'http://192.168.1.5:8090', name: 'TV', user: 'and', password: 'secret' } });
    expect(stopSpy).toHaveBeenCalled();
    expect(overlayGone()).toBe(true);
  });

  it('throws not-OMP when a foreign QR is decoded', async () => {
    stubCamera();
    h.impl = () => ({ data: 'https://evil.example/x' });
    const { wrapped } = await start();
    giveFrameSize();
    pendingRaf!();
    expect(await settle(wrapped)).toEqual({ err: notOmpQr() });
    expect(stopSpy).toHaveBeenCalled();
    expect(overlayGone()).toBe(true);
  });

  it('ignores a second concurrent scan while one is open (no second dialog or camera)', async () => {
    stubCamera();
    const first = scanPairQr();
    await new Promise((r) => setTimeout(r, 0)); // first overlay is up
    const second = await scanPairQr(); // re-entry must be a no-op, not a second camera
    expect(second).toBeNull();
    expect(document.querySelectorAll('dialog').length).toBe(1);
    (document.querySelector('dialog button') as HTMLButtonElement).click();
    expect(await first).toBeNull();
    expect(overlayGone()).toBe(true);
  });

  it('returns null and stops the camera when the user taps Close', async () => {
    stubCamera();
    const { wrapped } = await start();
    (document.querySelector('dialog button') as HTMLButtonElement).click();
    expect(await settle(wrapped)).toEqual({ ok: null });
    expect(stopSpy).toHaveBeenCalled();
    expect(overlayGone()).toBe(true);
  });

  it('returns null when hardware Back is pressed', async () => {
    stubCamera();
    const { wrapped } = await start();
    expect(runBack()).toBe(true);
    expect(await settle(wrapped)).toEqual({ ok: null });
    expect(stopSpy).toHaveBeenCalled();
    expect(overlayGone()).toBe(true);
  });

  it('returns null when Back is pressed during the permission prompt (no overlay leaks)', async () => {
    let release: (s: unknown) => void = () => {};
    stopSpy = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => new Promise((res) => { release = res; }) } });
    const p = scanPairQr();
    const wrapped = p.then((v) => ({ ok: v }), (e: unknown) => ({ err: String(e) }));
    await Promise.resolve(); // pushBack registered before getUserMedia resolves
    expect(runBack()).toBe(true);
    release({ getTracks: () => [{ stop: stopSpy }] });
    expect(await settle(wrapped, 200)).toEqual({ ok: null });
    expect(stopSpy).toHaveBeenCalled();
    expect(overlayGone()).toBe(true);
  });

  it('rejects with prepare-failed when video.play() fails, and cleans up', async () => {
    stubCamera({ playFail: true });
    const { wrapped } = await start();
    expect(await settle(wrapped)).toEqual({ err: scanPrepareFailed() });
    expect(stopSpy).toHaveBeenCalled();
    expect(overlayGone()).toBe(true);
  });

  it('rejects with prepare-failed on scan timeout, and cleans up', async () => {
    stubCamera();
    vi.useFakeTimers();
    const p = scanPairQr();
    const wrapped = p.then((v) => ({ ok: v }), (e: unknown) => ({ err: e instanceof Error ? e.message : String(e) }));
    await vi.runAllTimersAsync();
    expect(await wrapped).toEqual({ err: scanPrepareFailed() });
    expect(stopSpy).toHaveBeenCalled();
    expect(overlayGone()).toBe(true);
  });
});
