// The embedded TorrServer on the phone: status, autostart setting and the start sequence.
import { signal } from '@preact/signals';
import { native, type OmpNativeApi, type LocalServerInfo, type LocalDownloadProgress } from '../platform/native';
import { loadJson, saveJson, isObject } from '../../../src/store/storage';
import { addServer, setActiveServer, activeServer } from '../../../src/store/servers';
import { TorrServerClient } from '../../../src/api/torrserver';
import { errorMessage } from '../../../src/api/http';
import { isOlder } from '../../../src/lib/componentVersions';
import { log } from '../../../src/lib/log';
import { t, fmtNumber, fmtSize } from '../../../src/i18n';
import { ru } from '../../../src/i18n/ru';
import { en } from '../../../src/i18n/en';
import { TORRSERVER_VERSION } from './torrserverVersion';
import { STORE_BUILD } from '../../../src/storeMode';

export const LOCAL_URL = 'http://127.0.0.1:8090';
export const LOCAL_PORT = 8090;
/** Display name of the local server, in the current language (stored with the server when it is added). */
export const localName = () => t('localServer.name');

type NativeSlice = Pick<
  OmpNativeApi,
  | 'localServerInfo'
  | 'startLocalServer'
  | 'stopLocalServer'
  | 'downloadLocalServer'
  | 'cancelLocalServerDownload'
  | 'localServerCache'
  | 'clearLocalServerCache'
  | 'onLocalServerState'
>;

export interface LocalServerDeps {
  native: NativeSlice;
  echo: (url: string) => Promise<string>;
}

const realDeps: LocalServerDeps = {
  native,
  echo: (url) => new TorrServerClient({ url }).echo(),
};

let deps: LocalServerDeps = realDeps;

/** Replaces the side effects (tests); null restores the real ones. */
export function setLocalServerDeps(d: Partial<LocalServerDeps> | null): void {
  deps = d ? { ...realDeps, ...d } : realDeps;
}

export const localServer = signal<LocalServerInfo>({ supported: false, running: false });
/** Outdated pinned TorrServer: sheet on the phone (same role as `updatePrompt` for OMP). */
export const localUpdatePrompt = signal<LocalServerInfo | null>(null);

/** The pin of a restart that did not finish (the start failed, or was never reached); the next install retries it. */
let restartPending = '';

const KEY = 'tsp.localServer';
const SKIP_PIN_KEY = 'tsp.localServer.skipPin';

// autostart stays off until the user has started the server once; `autostartKnown` tells "never chosen" from "off"
let autostartKnown = false;

function readSkippedPin(): string {
  const v = loadJson<unknown>(SKIP_PIN_KEY, null, (x) => isObject(x) && typeof x.pin === 'string');
  return isObject(v) && typeof v.pin === 'string' ? v.pin : '';
}

function readAutostart(): boolean | null {
  const v = loadJson<unknown>(KEY, null, (x) => isObject(x) && typeof x.autostart === 'boolean');
  return isObject(v) ? (v.autostart as boolean) : null;
}

const initial = readAutostart();
autostartKnown = initial !== null;
export const localAutostart = signal<boolean>(initial === true);

/** Re-reads the persisted setting and drops in-memory install state (a new app session, tests). */
export function reloadLocalServerSettings(): void {
  const v = readAutostart();
  autostartKnown = v !== null;
  localAutostart.value = v === true;
  restartPending = '';
}

export function setAutostart(on: boolean): void {
  autostartKnown = true;
  localAutostart.value = on;
  saveJson(KEY, { autostart: on });
}

export async function refreshLocalServer(): Promise<void> {
  try {
    localServer.value = await deps.native.localServerInfo();
  } catch {
    localServer.value = { supported: false, running: false };
  }
}

/** Starts the service and refreshes the status; a failure goes into `localServer.error`. */
export async function startLocal(): Promise<void> {
  try {
    await deps.native.startLocalServer();
    if (!autostartKnown) setAutostart(true);
    await refreshLocalServer();
  } catch (e) {
    logStartFailure(e);
    await refreshLocalServer();
    localServer.value = { ...localServer.value, error: errorMessage(e) };
  }
}

export async function stopLocal(): Promise<void> {
  restartPending = '';
  try {
    await deps.native.stopLocalServer();
  } catch (e) {
    await refreshLocalServer();
    localServer.value = { ...localServer.value, error: errorMessage(e) };
    return;
  }
  await refreshLocalServer();
}

/** Bytes the server's disk cache occupies; 0 when unknown. */
export function localCacheBytes(): Promise<number> {
  return deps.native.localServerCache().catch(() => 0);
}

/** Empties the cache (the service restarts if it was running) and refreshes the status. */
export async function clearLocalCache(): Promise<void> {
  await deps.native.clearLocalServerCache();
  await refreshLocalServer();
}

export const CACHE_LIMIT_BYTES = 1024 * 1024 * 1024;

/** The native text (Russian or English, by the device language) says the binary cannot run here. */
export function isCannotRun(msg: string): boolean {
  return msg.startsWith(ru.localServer.cannotRun) || msg.startsWith(en.localServer.cannotRun);
}

/** Logs a failed start: an error entry when the server cannot run on this device at all. */
function logStartFailure(e: unknown): void {
  if (isCannotRun(errorMessage(e))) log('error', 'server', t('localServer.cannotRun'));
  else log('warn', 'server', t('localServer.logStartFailed'));
}

/** Thrown by setupLocal when the screen that ran it has gone after the download. */
export const SETUP_ABANDONED = 'setup-abandoned';

/** The binary has to be downloaded (first start) or updated (the pinned release changed). */
export function needsDownload(info: LocalServerInfo): boolean {
  return info.supported && (info.binary === 'missing' || info.binary === 'outdated');
}

/** A verified binary is on the phone (an outdated one still runs). */
export function canRun(info: LocalServerInfo): boolean {
  return info.supported && info.binary !== 'missing';
}

/** «~61 МБ» from the pinned download size; empty when unknown. */
export function downloadSize(info: LocalServerInfo): string {
  return info.downloadBytes ? '~' + fmtSize(Math.max(info.downloadBytes, 1024 * 1024)) : '';
}

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

/** «39% · 12 из 31 МБ» under the download bar; just «39%» when the size is unknown. */
export function downloadLine(pct: number, total: number | undefined): string {
  if (!total) return pct + '%';
  const [unit, digits] = total < GIB ? [MIB, 0] : [GIB, 1];
  return t('localServer.downloadedOf', { pct, done: fmtNumber((total * pct) / 100 / unit, digits), total: fmtSize(total) });
}

/** True for the rejection of a download the user cancelled. */
export function isDownloadCancelled(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { code?: unknown }).code === 'cancelled';
}

/** The plugin state as is (the setup screen decides whether to offer the download). */
export function getLocalServerInfo(): Promise<LocalServerInfo> {
  return deps.native.localServerInfo();
}

export function cancelLocalDownload(): Promise<void> {
  return deps.native.cancelLocalServerDownload().catch(() => {});
}

/** Step labels' state: index of the running step, 4 when everything is done. */
export const SETUP_STEPS = 4;

/**
 * The visible start sequence: prepare (download the binary when needed), start in the background, check /echo,
 * connect OMP. `onStep(i, version)` reports the step that is running now; the last call is `onStep(4, …)`.
 * `onDownload` gets the download progress; `download` false skips the update of an outdated binary (a missing one is
 * always downloaded). The download outlives the screen; when `alive()` is false after it, nothing is started (rejects
 * with SETUP_ABANDONED). Rejects at the failing step.
 */
export async function setupLocal(
  onStep: (step: number, version: string) => void,
  onDownload: (p: LocalDownloadProgress) => void = () => {},
  download = true,
  alive: () => boolean = () => true,
): Promise<void> {
  const info = await deps.native.localServerInfo();
  if (!info.supported) throw new Error(t('localServer.unsupported'));
  const pinned = info.pinVersion || TORRSERVER_VERSION;
  let version = (info.running && info.version) || pinned;
  onStep(0, version);
  if (needsDownload(info) && (download || info.binary === 'missing')) {
    version = pinned;
    onStep(0, version);
    log('info', 'server', info.binary === 'outdated' ? t('localServer.logUpdating') : t('localServer.logDownloading'));
    try {
      await deps.native.downloadLocalServer(onDownload);
    } catch (e) {
      log(isDownloadCancelled(e) ? 'info' : 'warn', 'server', isDownloadCancelled(e) ? t('localServer.logCancelled') : t('localServer.logDownloadFailed'));
      throw e;
    }
    log('info', 'server', t('localServer.logDownloaded'));
    // a running old version: restart on the new binary
    if (!alive()) throw new Error(SETUP_ABANDONED);
    if (info.running) await deps.native.stopLocalServer();
  }
  onStep(1, version);
  try {
    await deps.native.startLocalServer();
  } catch (e) {
    logStartFailure(e);
    throw e;
  }
  onStep(2, version);
  await deps.echo(LOCAL_URL);
  onStep(3, version);
  const s = addServer({ name: localName(), url: LOCAL_URL });
  setActiveServer(s.id);
  if (!autostartKnown) setAutostart(true);
  await refreshLocalServer();
  onStep(4, version);
}

/** The desktop app may know the embedded server by a loopback alias (localhost, [::1]) instead of 127.0.0.1. */
export function isEmbeddedServerUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && u.port === String(LOCAL_PORT) && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]');
  } catch {
    return false;
  }
}

/** True when the chosen OMP server is a remote one: then the embedded server must not boot on its own. */
function remoteServerActive(): boolean {
  const s = activeServer.value;
  return typeof __DESKTOP__ !== 'undefined' && __DESKTOP__ && !!s && !isEmbeddedServerUrl(s.url);
}

/** App start: refresh the status and, when enabled, start the server without any UI. */
export async function autostartLocal(): Promise<void> {
  await refreshLocalServer();
  const st = localServer.value;
  // never downloads on its own: without a binary the user starts it from the screen;
  // an outdated pin is offered by checkLocalServerUpdate / LocalUpdateSheet
  if (localAutostart.value && canRun(st) && !st.running && !remoteServerActive()) await startLocal();
}

/**
 * After a new OMP pin ships: if the on-disk TorrServer is outdated and this pin was not skipped,
 * open the update sheet. Safe to call on launch and when the app returns to the foreground.
 */
export async function checkLocalServerUpdate(): Promise<'update' | 'latest' | 'skipped'> {
  // the store build never downloads a binary (updates come from the store, TorrServer the user installs himself),
  // so an outdated one must not raise the sheet with a download button
  if (STORE_BUILD) {
    localUpdatePrompt.value = null;
    return 'latest';
  }
  await refreshLocalServer();
  const st = localServer.value;
  if (!st.supported || st.binary !== 'outdated') {
    localUpdatePrompt.value = null;
    return 'latest';
  }
  const pin = st.pinVersion || TORRSERVER_VERSION;
  if (pin && pin === readSkippedPin()) {
    localUpdatePrompt.value = null;
    return 'skipped';
  }
  localUpdatePrompt.value = st;
  return 'update';
}

export function dismissLocalUpdate(): void {
  localUpdatePrompt.value = null;
}

/** Skip offering this pin until the next OMP TorrServer pin change. */
export function skipLocalPin(pin: string): void {
  if (pin) saveJson(SKIP_PIN_KEY, { pin });
  localUpdatePrompt.value = null;
}

/**
 * Restarts the embedded server so it runs the binary that is on disk. The pin is remembered until the start
 * succeeds: an already stopped server must not be booted by the autostart paths, but it is finished off by
 * installLocalUpdate, which is the restart the user asked for.
 */
async function restartPinned(pin: string, running: boolean): Promise<void> {
  restartPending = pin;
  try {
    if (running) await deps.native.stopLocalServer();
    await deps.native.startLocalServer();
  } catch (e) {
    await refreshLocalServer();
    throw e;
  }
  restartPending = '';
}

/**
 * Download the pinned TorrServer and restart it when it was running (or autostart is on).
 * Does not switch the active OMP server - unlike full setupLocal.
 */
export async function installLocalUpdate(onProgress: (p: LocalDownloadProgress) => void = () => {}): Promise<void> {
  const info = await deps.native.localServerInfo();
  if (!info.supported) throw new Error(t('localServer.unsupported'));
  const pin = info.pinVersion || TORRSERVER_VERSION;
  if (info.binary === 'ready') {
    // The pinned binary is on disk: a server still running an older version (or a restart left unfinished) needs a start.
    localUpdatePrompt.value = null;
    if ((info.running && isOlder(info.version || null, pin, true)) || (!info.running && restartPending === pin)) {
      await restartPinned(pin, info.running);
    }
    await refreshLocalServer();
    return;
  }
  if (info.binary !== 'outdated' && info.binary !== 'missing') {
    localUpdatePrompt.value = null;
    return;
  }
  const wasRunning = !!info.running;
  log('info', 'server', info.binary === 'outdated' ? t('localServer.logUpdating') : t('localServer.logDownloading'));
  try {
    await deps.native.downloadLocalServer(onProgress);
  } catch (e) {
    log(isDownloadCancelled(e) ? 'info' : 'warn', 'server', isDownloadCancelled(e) ? t('localServer.logCancelled') : t('localServer.logDownloadFailed'));
    throw e;
  }
  log('info', 'server', t('localServer.logDownloaded'));
  if (wasRunning) {
    await restartPinned(pin, true);
  } else if (localAutostart.value && !remoteServerActive()) {
    await deps.native.startLocalServer();
  }
  await refreshLocalServer();
  localUpdatePrompt.value = null;
}

/** Background TorrServer pin check: shortly after launch, then when OMP returns to the screen. */
export function installLocalUpdateChecks(run: () => void, delayMs = 3500): () => void {
  const timer = setTimeout(() => run(), delayMs);
  const onShow = () => {
    if (!document.hidden) run();
  };
  document.addEventListener('visibilitychange', onShow);
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onShow);
  };
}

/** Keeps the store in sync with the service (notification «Остановить», crash). Returns the unsubscribe. */
export function watchLocalServer(): () => void {
  return deps.native.onLocalServerState((s) => {
    localServer.value = { ...localServer.value, running: s.running, error: s.error };
    if (s.error && isCannotRun(s.error)) log('error', 'server', t('localServer.cannotRun'));
    if (s.running) void refreshLocalServer().then(() => void checkLocalServerUpdate().catch(() => {}));
  });
}
