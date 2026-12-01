import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { scanPairQr, pairFromRaw, setQrScanner, scanUnavailable, notOmpQr } from '../src/platform/qr';

const OMP_URI =
  'https://omp-player.online/pair?v=1&url=' + encodeURIComponent('http://192.168.1.5:8090') + '&name=TV#user=and&password=secret';

const realMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

function setMediaDevices(value: unknown): void {
  Object.defineProperty(navigator, 'mediaDevices', { value, configurable: true, writable: true });
}
function restoreMediaDevices(): void {
  if (realMediaDevices) Object.defineProperty(navigator, 'mediaDevices', realMediaDevices);
  else delete (navigator as { mediaDevices?: unknown }).mediaDevices;
}

beforeEach(() => {
  setQrScanner(null);
});

afterEach(() => {
  restoreMediaDevices();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('pairFromRaw', () => {
  it('parses a valid OMP pairing uri into pairing data', () => {
    const d = pairFromRaw(OMP_URI);
    expect(d.url).toBe('http://192.168.1.5:8090');
    expect(d.name).toBe('TV');
    expect(d.user).toBe('and');
    expect(d.password).toBe('secret');
  });

  it('rejects a foreign code with the not-OMP message', () => {
    expect(() => pairFromRaw('https://example.com/pair?v=1&url=x')).toThrow(notOmpQr());
  });
});

describe('scanPairQr (own web scanner)', () => {
  it('uses the override when one is set', async () => {
    const fake = { url: 'http://tv' };
    setQrScanner(async () => fake);
    await expect(scanPairQr()).resolves.toBe(fake);
  });

  it('rejects as unavailable when the camera API is missing', async () => {
    setMediaDevices(undefined);
    await expect(scanPairQr()).rejects.toThrow(scanUnavailable());
  });

  it('rejects as unavailable when getUserMedia is denied', async () => {
    setMediaDevices({ getUserMedia: () => Promise.reject(new Error('NotAllowedError')) });
    await expect(scanPairQr()).rejects.toThrow(scanUnavailable());
  });
});
