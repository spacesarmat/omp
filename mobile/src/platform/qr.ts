// QR scan of the pairing code shown on the TV: our own cross-platform scanner.
// Uses getUserMedia + jsQR so it runs the same on the Android WebView, iOS, desktop and plain browser,
// with no dependency on Google Play Services (whose code-scanner activity crashed on devices without the module).
import jsQR from 'jsqr';
import { parsePairUri, type PairData } from '../../../src/lib/pairing';
import { t } from '../../../src/i18n';
import { pushBack } from '../ui/backStack';

export const notOmpQr = () => t('errors.qrNotOmp');
export const scanUnavailable = () => t('errors.qrUnavailable');
export const scanPrepareFailed = () => t('errors.qrPrepareFailed');

export type QrScanner = () => Promise<PairData | null>;

let override: QrScanner | null = null;
let scanning = false; // re-entry guard: a second call while a scan is open does not start another camera/dialog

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
 * Opens a modal camera overlay and resolves with the first QR payload it decodes, or null when the
 * user closes it or presses Back (including while the permission prompt is up). Rejects with
 * scanUnavailable / scanPrepareFailed on camera problems. Always stops the camera and removes the
 * overlay on any exit.
 */
function scanRawValue(): Promise<string | null> {
  if (!cameraAvailable()) return Promise.reject(new Error(scanUnavailable()));
  return new Promise<string | null>((resolve, reject) => {
    let settled = false;
    let stream: MediaStream | null = null;
    let dialog: HTMLDialogElement | null = null;
    let raf = 0;
    let timer = 0;
    let unpush = (): void => {};
    const prevFocus = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;

    const teardown = () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      unpush();
      if (stream) stream.getTracks().forEach((tk) => tk.stop());
      stream = null;
      if (dialog) {
        try { if (dialog.open && typeof dialog.close === 'function') dialog.close(); } catch { /* ignore */ }
        dialog.remove();
        dialog = null;
      }
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus(); } catch { /* element may be gone */ }
      }
    };
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      teardown();
      fn();
    };

    // Handle hardware Back from the moment the scan starts (also during the permission prompt).
    unpush = pushBack(() => { settle(() => resolve(null)); return true; });
    timer = window.setTimeout(() => settle(() => reject(new Error(scanPrepareFailed()))), SCAN_TIMEOUT_MS);

    const onFrame = (video: HTMLVideoElement, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): void => {
      if (settled) return;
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
        if (code && code.data) { settle(() => resolve(code.data)); return; }
      }
      raf = requestAnimationFrame(() => onFrame(video, ctx, canvas));
    };

    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(
      (s) => {
        if (settled) { s.getTracks().forEach((tk) => tk.stop()); return; } // backed out while the prompt was up
        stream = s;
        let video: HTMLVideoElement; let ctx: CanvasRenderingContext2D | null; let canvas: HTMLCanvasElement;
        try {
          const d = document.createElement('dialog');
          d.setAttribute('aria-label', t('connect.scanQr'));
          d.style.cssText = 'border:0;padding:0;margin:0;width:100vw;height:100vh;max-width:100%;max-height:100%;background:#000;overflow:hidden';
          video = document.createElement('video');
          video.setAttribute('playsinline', '');
          video.muted = true;
          video.setAttribute('aria-hidden', 'true');
          video.style.cssText = 'width:100%;height:100%;object-fit:cover;background:#000';
          const bar = document.createElement('div');
          bar.style.cssText = 'position:absolute;left:0;right:0;top:0;display:flex;align-items:center;gap:12px;padding:12px;color:#fff';
          const hint = document.createElement('span');
          hint.textContent = t('connect.scanQr');
          hint.style.cssText = 'flex:1;font:inherit';
          const close = document.createElement('button');
          close.type = 'button';
          close.textContent = t('common.close');
          close.style.cssText = 'min-width:44px;min-height:44px;padding:8px 16px;border-radius:999px;border:0;background:rgba(0,0,0,.6);color:#fff;font:inherit';
          close.addEventListener('click', () => settle(() => resolve(null)));
          d.addEventListener('cancel', () => settle(() => resolve(null))); // Escape / system dismiss
          bar.append(hint, close);
          d.append(video, bar);
          document.body.append(d);
          dialog = d;
          video.srcObject = stream;
          canvas = document.createElement('canvas');
          ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (typeof d.showModal === 'function') { try { d.showModal(); } catch { d.setAttribute('open', ''); } }
          else d.setAttribute('open', '');
          try { close.focus(); } catch { /* ignore */ }
        } catch { settle(() => reject(new Error(scanPrepareFailed()))); return; }

        video.play().then(
          () => { if (!settled) onFrame(video, ctx as CanvasRenderingContext2D, canvas); },
          () => settle(() => reject(new Error(scanPrepareFailed())))
        );
      },
      () => settle(() => reject(new Error(scanUnavailable()))) // denied / no camera
    );
  });
}

/** Resolves with the pairing data, null if the user closed the scanner or a scan is already open, rejects for a foreign code. */
export async function scanPairQr(): Promise<PairData | null> {
  if (override) return override();
  if (scanning) return null; // a scanner is already showing; ignore the re-entry
  scanning = true;
  try {
    let raw: string | null;
    try {
      raw = await scanRawValue();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(msg === scanUnavailable() || msg === scanPrepareFailed() ? msg : scanUnavailable());
    }
    if (raw === null) return null;
    return pairFromRaw(raw);
  } finally {
    scanning = false;
  }
}
