// QR scan of the pairing code shown on the TV: our own cross-platform scanner.
// Uses getUserMedia + jsQR so it runs the same on the Android WebView, iOS, desktop and plain browser,
// with no dependency on Google Play Services (whose code-scanner activity crashed on devices without the module).
import jsQR from 'jsqr';
import { parsePairUri, type PairData } from '../../../src/lib/pairing';
import { t } from '../../../src/i18n';

export const notOmpQr = () => t('errors.qrNotOmp');
export const scanUnavailable = () => t('errors.qrUnavailable');
export const scanPrepareFailed = () => t('errors.qrPrepareFailed');

export type QrScanner = () => Promise<PairData | null>;

let override: QrScanner | null = null;

/** Replaces the scanner (tests); null restores the real one. */
export function setQrScanner(fn: QrScanner | null): void {
  override = fn;
}

const SCAN_TIMEOUT_MS = 60000;
const DECODE_MAX_EDGE = 640; // downscale the longest edge before decoding (jsQR perf on low-end phones)

/** Turns a scanned payload into pairing data; rejects anything that is not an OMP pairing code. */
export function pairFromRaw(raw: string): PairData {
  const data = parsePairUri(raw);
  if (!data) throw new Error(notOmpQr());
  return data;
}

function cameraAvailable(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
}

/**
 * Opens a full-screen camera overlay and resolves with the first QR payload it decodes.
 * Resolves null when the user closes it; rejects with scanUnavailable/scanPrepareFailed on camera problems.
 */
async function scanRawValue(): Promise<string | null> {
  if (!cameraAvailable()) throw new Error(scanUnavailable());
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  } catch {
    throw new Error(scanUnavailable()); // denied, no camera, or no permission
  }

  return new Promise<string | null>((resolve, reject) => {
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#000;display:flex;flex-direction:column';
    const video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.muted = true;
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'flex:1;width:100%;height:100%;object-fit:cover;background:#000';
    const bar = document.createElement('div');
    bar.style.cssText = 'position:absolute;left:0;right:0;top:0;display:flex;justify-content:flex-end;padding:12px';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = t('common.close');
    close.style.cssText = 'min-width:44px;min-height:44px;padding:8px 16px;border-radius:999px;border:0;background:rgba(0,0,0,.6);color:#fff;font:inherit';
    bar.append(close);
    root.append(video, bar);
    document.body.append(root);
    video.srcObject = stream;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let raf = 0;
    let settled = false;
    let timer = 0;

    const teardown = () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      stream.getTracks().forEach((tk) => tk.stop());
      root.remove();
    };
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      teardown();
      fn();
    };

    close.addEventListener('click', () => finish(() => resolve(null)));
    timer = window.setTimeout(() => finish(() => reject(new Error(scanPrepareFailed()))), SCAN_TIMEOUT_MS);

    const tick = () => {
      if (settled) return;
      if (ctx) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (vw && vh) {
          const scale = Math.min(1, DECODE_MAX_EDGE / Math.max(vw, vh));
          const w = Math.round(vw * scale);
          const h = Math.round(vh * scale);
          canvas.width = w;
          canvas.height = h;
          ctx.drawImage(video, 0, 0, w, h);
          const img = ctx.getImageData(0, 0, w, h);
          const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (code && code.data) {
            finish(() => resolve(code.data));
            return;
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };

    video.play().then(
      () => {
        if (!settled) raf = requestAnimationFrame(tick);
      },
      () => finish(() => reject(new Error(scanPrepareFailed())))
    );
  });
}

/** Resolves with the pairing data, null if the user closed the scanner, rejects for a foreign code. */
export async function scanPairQr(): Promise<PairData | null> {
  if (override) return override();
  let raw: string | null;
  try {
    raw = await scanRawValue();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(msg === scanUnavailable() || msg === scanPrepareFailed() ? msg : scanUnavailable());
  }
  if (raw === null) return null;
  return pairFromRaw(raw);
}
