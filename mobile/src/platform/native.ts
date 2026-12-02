// Wrapper over the native Android plugin OmpNative (android/.../OmpNativePlugin.kt).
// The plugin is transport only: SSDP, TV sockets, intents, APK install, player server, embedded TorrServer.
// SSAP lives in src/tv.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { createSecretStore, createSourceHttp, type NativeHttpRequest } from '../../../src/sources/http';
import { t } from '../../../src/i18n';
import { browserUdpSend, sendWake } from '../tv/power/wol';
import { log } from '../../../src/lib/log';
import { sanitizeP2160, type P2160Result } from '../../../src/player/player2160';
import type { HttpResponse, NativeBilling, NativeBillingAnswer, SecretStore, SourceHttp } from '../../../src/sources/types';
import type { ApkAbi, UpdateInfo } from '../../../src/lib/updateInfo';
import type { CloudflareVisibleRequest } from '../../../src/sources/cloudflareCheck';
import type { BrowserLoginRequest } from '../../../src/sources/browserLogin';

type ApkFiles = NonNullable<UpdateInfo['apks']>;

export interface FoundTv {
  ip: string;
  name: string;
  model?: string;
}

/** Android TV with OMP found by NSD (`_omp._tcp`): control server address, NSD name, OMP version (TXT `v`). */
export interface FoundOmpTv {
  ip: string;
  port: number;
  name: string;
  version: string;
}

/** Google Cast device found by NSD (`_googlecast._tcp`): Android TV / Google TV boxes, also speakers and Chromecasts. */
export interface FoundCastTv {
  ip: string;
  name: string;
  /** TXT `md`, e.g. «Chromecast HD». */
  model?: string;
}

/** A TV found for network power (SSDP / mDNS), not necessarily running OMP. */
export interface FoundNetTv {
  ip: string;
  kind: 'lg' | 'samsung' | 'google';
  name: string;
  mac?: string;
}

/** ESP IR learner (`_omp-ir._tcp`). */
export interface FoundLearner {
  ip: string;
  port: number;
  name: string;
}

/** The embedded TorrServer binary on the phone: the pinned one, an older one (still runs) or none. */
export type LocalBinaryState = 'ready' | 'outdated' | 'missing';

/** The embedded TorrServer (arm64 only), port 8090. Not in the APK: downloaded on demand. */
export interface LocalServerInfo {
  supported: boolean;
  running: boolean;
  /** Absent off-device and on unsupported phones. */
  binary?: LocalBinaryState;
  /** Size of the pinned download in bytes. */
  downloadBytes?: number;
  /** The pinned TorrServer release. */
  pinVersion?: string;
  /** A download is running (started by an earlier screen or page load). */
  downloading?: boolean;
  /** Its last percent. */
  downloadPercent?: number;
  /** The phone is on mobile data (not Wi-Fi): ask before the download. */
  mobileData?: boolean;
  version?: string;
  /** Wi-Fi IPv4 of the phone. */
  ip?: string;
  /** A VPN is active: other devices may not reach the phone. */
  vpn?: boolean;
  error?: string;
}

/** The phone's TV search server (PhoneRpcService): the address the TV calls. Never logged (the token is a credential). */
export interface RpcInfo {
  running: boolean;
  /** Wi-Fi IPv4 of the phone; null without Wi-Fi. */
  ip: string | null;
  port: number;
  token: string;
  /** Phone model, e.g. «Samsung SM-G998B». */
  name: string;
}

export interface LocalServerState {
  running: boolean;
  error?: string;
}

/** Download progress: `percent` while downloading, then the checksum check. */
export interface LocalDownloadProgress {
  phase: 'download' | 'verify';
  percent?: number;
}

export interface Open2160Options {
  items: { url: string; title: string }[];
  start: number;
  positionMs: number;
  fromStart: boolean;
  segments: string;
  /** More Intent extras for 2160 Player (the external tracks, src/player/externalTracks.ts); an older APK ignores them. */
  extras?: { [key: string]: string | string[] };
  /** The player's result extras to hand back in `extras` of the answer. */
  resultKeys?: string[];
  /** playEmbedded2160 only: «Звук в фоне» (the phone's media service and sound with the screen off). */
  background?: boolean;
}

export interface AudioPlayItemRequest {
  url: string;
  title: string;
  fileId: number;
  startMs: number;
  endMs: number;
}

export interface AudioPlayRequest {
  book: string;
  hash: string;
  start: number;
  positionMs: number;
  items: AudioPlayItemRequest[];
}

export interface AudioControlRequest {
  cmd: 'toggle' | 'play' | 'pause' | 'seek' | 'next' | 'prev' | 'speed' | 'sleep' | 'stop';
  ms?: number;
  speed?: number;
  sleep?: string;
}

export interface AudioPlayState {
  active: boolean;
  playing: boolean;
  index: number;
  positionMs: number;
  durationMs: number;
  speed: number;
  sleep: string;
  /** Remaining sleep timer, ms. 0 when it is off or «end of chapter». */
  sleepLeftMs: number;
  /** Tracks in the queue. */
  count: number;
  title: string;
  book: string;
  hash: string;
  fileId: number;
  error?: string;
}

/** One read of the connected network. No list of nearby networks. */
export interface WifiCurrentRaw {
  unsupported?: boolean;
  permission?: string | null;
  location?: string | null;
  transport?: string | null;
  ssid?: string | null;
}

export interface OmpNativeApi {
  available: boolean;
  discoverTvs(timeoutMs: number): Promise<FoundTv[]>;
  /** NSD search for Android TVs with OMP; stops after `timeoutMs`. */
  discoverOmpTvs(timeoutMs: number, group?: string): Promise<FoundOmpTv[]>;
  /** Install assistant: NSD search for Google Cast devices; stops after `timeoutMs`. */
  discoverCastTvs(timeoutMs: number, group?: string): Promise<FoundCastTv[]>;
  /** Stops running NSD searches early (the screen that started them has gone). */
  stopDiscovery(group?: string): Promise<void>;
  /** Install assistant: which install ports (9922, 9991, 5555, 8095) accept TCP on a home-network IP. */
  probePorts(ip: string, ports: number[], timeoutMs: number): Promise<number[]>;
  /** Hosts of the phone's /24 that accept TCP on Jackett / Prowlarr / FlareSolverr / TorrServer ports; null without Wi-Fi (rejects off-device). */
  scanLan(ports: number[], timeoutMs?: number): Promise<{ ip: string; port: number }[] | null>;
  /** Phone model for the TV's list of paired phones; «Телефон» when unknown. */
  phoneName(): Promise<string>;
  /** Friendly name and the manufacturer+model code, for history rows stored before the friendly name. */
  phoneIdentity(): Promise<{ name: string; model: string }>;
  /**
   * Opens the socket and sends `register`; resolves once open with the port that worked.
   * Both ports (ws:3000, wss:3001) are raced; `preferPort` is tried alone first (2 s).
   */
  tvConnect(ip: string, register: object, preferPort?: 3000 | 3001): Promise<{ port: 3000 | 3001 }>;
  /** Hosts that may be reached over plain HTTP besides LAN and loopback. */
  setCleartextHosts(hosts: string[]): Promise<void>;
  /** Remembers a TV certificate the user just confirmed. */
  trustTvCert(host: string, fingerprint: string): Promise<void>;
  /** Any SSAP message (JSON). */
  tvSend(message: object): Promise<void>;
  /** Every incoming message of the main socket. */
  onTvMessage(cb: (msg: any) => void): () => void;
  onTvClosed(cb: (reason: string) => void): () => void;
  /** ws/wss address from getPointerInputSocket; must point to the connected TV. */
  pointerConnect(socketPath: string): Promise<void>;
  /** 'type:button\nname:UP\n\n' etc. */
  pointerSend(frame: string): Promise<void>;
  tvDisconnect(): Promise<void>;
  /** Wake-on-LAN magic packet (global and subnet broadcast, UDP 9 and 7), repeated 3 times. */
  wakeOnLan(mac: string, ip: string, broadcast?: string): Promise<void>;
  /** IR blaster. receive is true only when the phone exposes a receive API. */
  irHardware(): Promise<{ transmit: boolean; receive: boolean }>;
  irTransmit(frequency: number, pulses: number[]): Promise<void>;
  /** Native IR learn. Rejects when the phone cannot receive. */
  irLearn(): Promise<{ frequency: number; pulses: number[] } | null>;
  /** Samsung remote websocket: connect if needed, send the JSON body, return the hello message. */
  samsungClick(ip: string, path: string, body: string): Promise<{ message: string }>;
  discoverNetTvs(timeoutMs: number): Promise<FoundNetTv[]>;
  discoverLearners(timeoutMs: number): Promise<FoundLearner[]>;
  openExternal(url: string, mime: string): Promise<void>;
  /** The installed 2160 Player package; null when it is missing, the app is older or off-device. */
  player2160(): Promise<string | null>;
  /** versionName of that package. null when the player is missing or the name is not a version. */
  player2160Version(): Promise<string | null>;
  /** Opens the queue in 2160 Player; resolves with what it handed back (null: an older app without it). */
  open2160(o: Open2160Options): Promise<P2160Result | null>;
  /** True when this app carries 2160 Player's screen (player-core) for playEmbedded2160; false off-device or in an older app. */
  embedded2160(): Promise<boolean>;
  /** Plays the queue in the 2160 screen inside OMP; resolves with what it handed back (null: an older app without it). */
  playEmbedded2160(o: Open2160Options): Promise<P2160Result | null>;
  /** Asks for the notification permission before playback, so the dialog is not over the player. */
  audioPrepare(): Promise<void>;
  /** Plays an audiobook queue in the native audio session (null off-device or on an older app). */
  audioPlay(o: AudioPlayRequest): Promise<AudioPlayState | null>;
  /** play, pause, toggle, seek (±ms), next, prev, speed, sleep, stop. */
  audioControl(o: AudioControlRequest): Promise<AudioPlayState | null>;
  /** The native player, or null when nothing is loaded / off-device. */
  audioState(): Promise<AudioPlayState | null>;
  onAudio(cb: (s: AudioPlayState) => void): () => void;
  /** Hash from a tapped audiobook notification, or null. */
  takePendingAudioOpen(): Promise<string | null>;
  onAudioOpen(cb: (hash: string) => void): () => void;
  /** apks: the feed's per-ABI APKs, the plugin installs the device's one (url/sha256 = universal fallback). */
  downloadAndInstallApk(url: string, sha256: string, onProgress: (percent: number) => void, apks?: ApkFiles, packageName?: string): Promise<void>;
  /** Feed key of this device's APK (Build.SUPPORTED_ABIS[0]: arm64 / armv7); null = universal. */
  deviceAbiKey(): Promise<ApkAbi | null>;
  /** Deferred desktop update result, read once after the app restarts. */
  takePendingUpdateResult?(): Promise<{ status: 'success' | 'error'; message?: string } | null>;
  /** «Установка неизвестных приложений» is allowed for OMP (true when it cannot be told: nothing to explain). */
  canInstallApks(): Promise<boolean>;
  /** false on store channels (RuStore) where in-app APK install is forbidden; updates go through the store. */
  selfInstallEnabled(): Promise<boolean>;
  takePendingMagnet(): Promise<string | null>;
  /** Native crash and hang text, or '' when this build has no watcher. */
  takeNativeCrashes(): Promise<string>;
  /** A JPEG data URL of the current page for a manual report, or '' when it is unavailable. */
  takeScreenshot(): Promise<string>;
  onMagnet(cb: (link: string) => void): () => void;
  /** Starts the server (idempotent) on the interface that reaches tvIp; resolves the report URL. */
  startPlayerServer(tvIp: string): Promise<string>;
  stopPlayerServer(): Promise<void>;
  /** Commands the TV gets in its next response (in order, delivered once). */
  queuePlayerCommands(cmds: object[]): Promise<void>;
  /** Raw body of every TV message. */
  onPlayerMessage(cb: (body: string) => void): () => void;
  /** Off-device: not supported, not running. */
  localServerInfo(): Promise<LocalServerInfo>;
  /** Starts the foreground service; resolves once the server answers (rejects after 15 s). */
  startLocalServer(): Promise<LocalServerInfo>;
  stopLocalServer(): Promise<void>;
  /**
   * Downloads the pinned TorrServer binary from its GitHub release (sha256 and size checked; a broken download
   * resumes). A call while a download runs joins it. Rejects with Russian text that says what to do next; `code`
   * 'cancelled' after cancelLocalServerDownload.
   */
  downloadLocalServer(onProgress: (p: LocalDownloadProgress) => void): Promise<LocalServerInfo>;
  cancelLocalServerDownload(): Promise<void>;
  /** Bytes used by the server's disk cache. */
  localServerCache(): Promise<number>;
  /** Stops the server if running, empties the cache, starts it again. */
  clearLocalServerCache(): Promise<void>;
  /** Wi-Fi IPv4 of the phone; null without Wi-Fi or off-device. */
  localIpv4(): Promise<string | null>;
  /**
   * SSID of the connected Wi-Fi when the app already has the permission. Never starts a scan and never asks.
   * `{ available: false }` when the name cannot be read (no permission, browser, or unknown).
   */
  wifiHint(): Promise<{ available: boolean; ssid: string | null }>;
  /**
   * The connected network only. Does not scan and does not ask for permission.
   * `unsupported` in a browser. A missing name stays null.
   */
  wifiCurrent(): Promise<WifiCurrentRaw>;
  /** Asks for the SSID permission, then reads the connected network. Call only after the person agrees. */
  requestWifiName(): Promise<WifiCurrentRaw>;
  /** TV search on (foreground service) or off (stops it and revokes the token); null off-device or when off. */
  rpcSetEnabled(on: boolean): Promise<RpcInfo | null>;
  /** The TV search address; null off-device or when off. */
  rpcInfo(): Promise<RpcInfo | null>;
  onLocalServerState(cb: (state: LocalServerState) => void): () => void;
  /** Search sources: HTTP without CORS, browser User-Agent, cookies per site, body decoded by charset. */
  http(req: NativeHttpRequest): Promise<HttpResponse>;
  /** Forgets the cookies of the site of `url`. */
  httpClearCookies(url: string): Promise<void>;
  /** Keystore-encrypted storage for tracker logins; null when the key is not set. */
  secretGet(key: string): Promise<string | null>;
  secretSet(key: string, value: string): Promise<void>;
  secretDelete(key: string): Promise<void>;
  /** OMP subscription: the refresh token lives in the app (Keystore), one refresh at a time for every page. */
  billingRefresh(deviceId: string, stale: string): Promise<NativeBillingAnswer>;
  billingAdopt(refreshToken: string): Promise<{ volatile: boolean }>;
  billingStatus(): Promise<{ present: boolean; volatile: boolean }>;
  billingForget(): Promise<void>;
  /** Writes `text` to a file `name` and opens the system «Поделиться». */
  shareText(o: { name: string; text: string; title?: string }): Promise<void>;
  /**
   * Opens the system share sheet with plain text (ACTION_SEND, EXTRA_TEXT). No file.
   * 'sheet' when the chooser opened, 'copied' when this browser has no plugin and the text went to the clipboard.
   */
  shareMessage(o: { text: string; title?: string; subject?: string }): Promise<'sheet' | 'copied'>;
  /** The page's resolved UI language for the native copy (SharedPreferences `omp.lang`); never rejects, no-op off-device. */
  setLanguage(lang: string): Promise<void>;
  /** Phone only: lock Activity to portrait or restore sensor; never rejects, no-op off-device / TV / old APK. */
  setOrientation(mode: 'portrait' | 'unlock'): Promise<void>;
  /** Phone only: while the remote is open, volume keys go to the TV instead of the phone. */
  setHwVolume(on: boolean): Promise<void>;
  /** The visible Cloudflare check (native sheet); cookies never come back. */
  cloudflareVisible(req: CloudflareVisibleRequest): Promise<{ result?: string; sent?: boolean; via?: string }>;
  /** When the stored Cloudflare clearance of the site of url ends; null without one (or off-device). */
  cloudflareClearance(url: string): Promise<number | null>;
  /** Polls the paired Android TV for «Пройти на телефоне» / «Войти на телефоне» (null stops). */
  cloudflareWatch(target: { url: string; token: string; notify: string; notifyLogin?: string } | null): Promise<void>;
  /** The TV's check still waiting for the person (the app was opened from the notification). */
  cloudflarePending(): Promise<TvCloudflareRequest | null>;
  onCloudflareRequest(cb: (r: TvCloudflareRequest) => void): () => void;
  /** Refuses the TV's request without a sheet (the TV hears «failed»). */
  cloudflareDecline(id: string): Promise<void>;
  /** «Войти через браузер» (native sheet with the site's login page); cookies never come back. */
  siteBrowserLogin(req: BrowserLoginRequest): Promise<{ result?: string; host?: string; via?: string; sent?: boolean }>;
  /** Tells the native side which Android TV this phone is paired with (null: none); session cookies go only there. */
  pairedTv(target: { url: string; token: string } | null): Promise<void>;
  /**
   * «Передать вход на телевизор» with browser sessions: the native side adds each site's session cookies and User-Agent
   * to `payload` and posts it to the paired TV registered with pairedTv (they never pass through the page). Resolves the
   * TV's answer.
   */
  siteSessionSend(o: {
    payload: unknown;
    sessions: { [id: string]: string[] };
    timeoutMs?: number;
  }): Promise<{ status: number; data: { [k: string]: unknown } | null; missing: string[] }>;
}

/**
 * «Пройти на телефоне»: the TV asks the phone to pass the check of a site (its root only); kind 'login' («Войти на
 * телефоне»): to sign in to the site `source` in the browser and send the session.
 */
export interface TvCloudflareRequest {
  id: string;
  site: string;
  url: string;
  kind?: 'login';
  source?: string;
}

function tvRequest(v: unknown): TvCloudflareRequest | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { id?: unknown; site?: unknown; url?: unknown };
  if (typeof o.id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(o.id)) return null;
  if (typeof o.site !== 'string' || !o.site || o.site.length > 60) return null;
  if (typeof o.url !== 'string' || !/^https?:\/\/[^/?#@\s]+\/$/i.test(o.url)) return null;
  const r: TvCloudflareRequest = { id: o.id, site: o.site, url: o.url };
  const x = v as { kind?: unknown; source?: unknown };
  if (x.kind === 'login') {
    if (typeof x.source !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(x.source)) return null;
    r.kind = 'login';
    r.source = x.source;
  } else if (x.kind !== undefined && x.kind !== 'check') return null;
  return r;
}

interface OmpNativePlugin {
  discoverTvs(o: { timeoutMs: number }): Promise<{ tvs: FoundTv[] }>;
  discoverOmpTvs(o: { timeoutMs: number; group?: string }): Promise<{ tvs?: unknown }>;
  discoverCastTvs(o: { timeoutMs: number; group?: string }): Promise<{ tvs?: unknown }>;
  probePorts(o: { ip: string; ports: number[]; timeoutMs: number }): Promise<{ open?: unknown }>;
  scanLan(o: { ports: number[]; timeoutMs?: number }): Promise<{ hits?: unknown; lan?: unknown }>;
  stopDiscovery(o: { group?: string }): Promise<void>;
  phoneName(): Promise<{ name?: string | null; model?: string | null }>;
  tvConnect(o: { ip: string; register: string; preferPort?: number }): Promise<{ port: 3000 | 3001 }>;
  setCleartextHosts?(o: { hosts: string[] }): Promise<void>;
  trustTvCert?(o: { host: string; fingerprint: string }): Promise<void>;
  tvSend(o: { json: string }): Promise<void>;
  tvDisconnect(): Promise<void>;
  pointerConnect(o: { url: string }): Promise<void>;
  pointerSend(o: { frame: string }): Promise<void>;
  wakeOnLan(o: { mac: string; ip: string; broadcast?: string }): Promise<void>;
  irHardware?(): Promise<{ transmit?: boolean; receive?: boolean }>;
  irTransmit?(o: { frequency: number; pulses: number[] }): Promise<void>;
  irLearn?(): Promise<{ frequency?: number; pulses?: number[] }>;
  samsungClick?(o: { ip: string; path: string; body: string }): Promise<{ message?: string }>;
  discoverNetTvs?(o: { timeoutMs: number }): Promise<{ tvs?: unknown }>;
  discoverLearners?(o: { timeoutMs: number }): Promise<{ devices?: unknown }>;
  openExternal(o: { url: string; mime: string }): Promise<void>;
  player2160?(): Promise<{ package?: unknown; version?: unknown; embedded?: unknown }>;
  open2160?(o: Open2160Options): Promise<unknown>;
  playEmbedded2160?(o: Open2160Options): Promise<unknown>;
  audioPrepare?(): Promise<void>;
  audioPlay?(o: AudioPlayRequest): Promise<unknown>;
  audioControl?(o: AudioControlRequest): Promise<unknown>;
  audioState?(): Promise<unknown>;
  downloadAndInstallApk(o: { url: string; sha256: string; apks?: ApkFiles; packageName?: string }): Promise<void>;
  deviceAbiKey(): Promise<{ key?: unknown }>;
  canInstallApks?(): Promise<{ granted?: unknown; selfInstall?: unknown }>;
  takePendingMagnet(): Promise<{ link?: string | null }>;
  takeNativeCrashes?: () => Promise<{ text?: string }>;
  takeScreenshot?: () => Promise<{ data?: string }>;
  takePendingAudioOpen?(): Promise<{ hash?: string | null }>;
  startPlayerServer(o: { tvIp: string }): Promise<{ url: string }>;
  stopPlayerServer(): Promise<void>;
  queuePlayerCommands(o: { json: string }): Promise<void>;
  localServerInfo(): Promise<Partial<LocalServerInfo>>;
  startLocalServer(): Promise<Partial<LocalServerInfo>>;
  stopLocalServer(): Promise<void>;
  downloadLocalServer(): Promise<Partial<LocalServerInfo>>;
  cancelLocalServerDownload(): Promise<void>;
  localServerCache(): Promise<{ usedBytes?: number }>;
  clearLocalServerCache(): Promise<{ usedBytes?: number }>;
  localIpv4(): Promise<{ ip?: string | null }>;
  wifiHint?(): Promise<{ available?: boolean; ssid?: string | null }>;
  wifiCurrent?(): Promise<{ permission?: unknown; location?: unknown; transport?: unknown; ssid?: unknown }>;
  requestWifiName?(): Promise<{ permission?: unknown; location?: unknown; transport?: unknown; ssid?: unknown }>;
  rpcSetEnabled(o: { on: boolean }): Promise<Partial<RpcInfo> & { enabled?: boolean }>;
  rpcInfo(): Promise<Partial<RpcInfo> & { enabled?: boolean }>;
  http(o: NativeHttpRequest): Promise<Partial<HttpResponse>>;
  httpClearCookies(o: { url: string }): Promise<void>;
  secretGet(o: { key: string }): Promise<{ value?: string | null }>;
  secretSet(o: { key: string; value: string }): Promise<void>;
  secretDelete(o: { key: string }): Promise<void>;
  billingRefresh(o: { deviceId: string; stale: string }): Promise<NativeBillingAnswer>;
  billingAdopt(o: { refreshToken: string }): Promise<{ volatile?: boolean }>;
  billingStatus(): Promise<{ present?: boolean; volatile?: boolean }>;
  billingForget(): Promise<void>;
  shareText(o: { name: string; text: string; title?: string }): Promise<void>;
  shareMessage?(o: { text: string; title?: string; subject?: string }): Promise<void>;
  setLanguage(o: { lang: string }): Promise<void>;
  setOrientation?(o: { mode: string }): Promise<void>;
  setHwVolume?(o: { on: boolean }): Promise<void>;
  cloudflareVisible(o: CloudflareVisibleRequest): Promise<{ result?: string; sent?: boolean; via?: string }>;
  cloudflareClearance(o: { url: string }): Promise<{ until?: number | null }>;
  cloudflareWatch(o: { url?: string; token?: string; notify?: string; notifyLogin?: string }): Promise<void>;
  siteBrowserLogin(o: BrowserLoginRequest): Promise<{ result?: string; host?: string; via?: string; sent?: boolean }>;
  pairedTv(o: { url?: string; token?: string }): Promise<void>;
  siteSessionSend(o: { payload: unknown; sessions: { [id: string]: string[] }; timeoutMs?: number }): Promise<{
    status?: unknown;
    data?: unknown;
    missing?: unknown;
  }>;
  cloudflarePending(): Promise<{ request?: unknown }>;
  cloudflareDecline(o: { id: string }): Promise<void>;
  addListener(event: 'cloudflareRequest', cb: (e: unknown) => void): Promise<PluginListenerHandle>;
  addListener(event: 'tvMessage', cb: (e: { json: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'tvClosed', cb: (e: { reason: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'apkProgress', cb: (e: { percent: number }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'magnetReceived', cb: (e: { link: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'playerMessage', cb: (e: { body: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'localServerState', cb: (e: Partial<LocalServerState>) => void): Promise<PluginListenerHandle>;
  addListener(event: 'localServerDownload', cb: (e: Partial<LocalDownloadProgress>) => void): Promise<PluginListenerHandle>;
  addListener(event: 'audio', cb: (e: unknown) => void): Promise<PluginListenerHandle>;
  addListener(event: 'audioOpen', cb: (e: { hash?: string }) => void): Promise<PluginListenerHandle>;
}

export const onlyAndroid = () => t('errors.onlyAndroid');

const available = Capacitor.isNativePlatform();
const plugin = available ? registerPlugin<OmpNativePlugin>('OmpNative') : null;

/** The registered plugin proxy for wrappers of other plugin methods (monitor/native.ts); null outside Android. */
export function rawPlugin(): unknown {
  return plugin;
}

function unavailable(): Promise<never> {
  return Promise.reject(new Error(onlyAndroid()));
}

/** Subscribes via the async addListener; the returned sync unsubscribe works before it settles too. */
function listen(add: () => Promise<PluginListenerHandle>): () => void {
  let removed = false;
  let handle: PluginListenerHandle | null = null;
  add().then(
    (h) => {
      if (removed) void h.remove();
      else handle = h;
    },
    () => {},
  );
  return () => {
    if (removed) return;
    removed = true;
    if (handle) void handle.remove();
  };
}

const noop = () => {};

/** Logs a failed native call (method name and message only) and passes the rejection on. */
function logged<T>(name: string, p: Promise<T>): Promise<T> {
  return p.then(
    (v) => v,
    (e) => {
      log('error', 'app', t('errors.nativeCall', { name: name, message: e && typeof e.message === 'string' ? e.message : t('errors.nativeFailed') }));
      throw e;
    },
  );
}

function parse(json: string): any {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

function word(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

/** Browser and a missing plugin say unsupported. They do not invent an SSID. */
async function readWifiCurrent(ask: boolean): Promise<WifiCurrentRaw> {
  const call = ask ? plugin && plugin.requestWifiName : plugin && plugin.wifiCurrent;
  if (!plugin || !call) return { unsupported: true };
  try {
    const r = await call.call(plugin);
    return {
      permission: word(r.permission),
      location: word(r.location),
      transport: word(r.transport),
      ssid: word(r.ssid),
    };
  } catch (e) {
    return { unsupported: true };
  }
}

function num(v: unknown): number {
  return typeof v === 'number' && isFinite(v) ? v : 0;
}

function audioStateOf(v: unknown): AudioPlayState | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { active?: unknown; title?: unknown; book?: unknown; sleep?: unknown; error?: unknown };
  if (o.active !== true) return null;
  const s: AudioPlayState = {
    active: true,
    playing: (o as { playing?: unknown }).playing === true,
    index: num((o as { index?: unknown }).index),
    positionMs: num((o as { positionMs?: unknown }).positionMs),
    durationMs: num((o as { durationMs?: unknown }).durationMs),
    speed: num((o as { speed?: unknown }).speed) || 1,
    sleep: typeof o.sleep === 'string' ? o.sleep : 'off',
    sleepLeftMs: num((o as { sleepLeftMs?: unknown }).sleepLeftMs),
    count: num((o as { count?: unknown }).count),
    title: typeof o.title === 'string' ? o.title : '',
    book: typeof o.book === 'string' ? o.book : '',
    hash: typeof (o as { hash?: unknown }).hash === 'string' ? ((o as { hash: string }).hash) : '',
    fileId: num((o as { fileId?: unknown }).fileId),
  };
  if (typeof o.error === 'string' && o.error) s.error = o.error;
  return s;
}

const RPC_TOKEN = /^[0-9a-f]{32}$/;

/** null when the TV search is off or the answer is malformed. */
function rpcInfo(r: (Partial<RpcInfo> & { enabled?: boolean }) | null | undefined): RpcInfo | null {
  if (!r || r.enabled !== true) return null;
  const port = r.port;
  if (typeof port !== 'number' || !Number.isInteger(port) || port <= 0 || port > 65535) return null;
  if (typeof r.token !== 'string' || !RPC_TOKEN.test(r.token)) return null;
  const ip = typeof r.ip === 'string' && IPV4.test(r.ip) ? r.ip : null;
  return { running: r.running === true, ip, port, token: r.token, name: text(r.name)?.slice(0, 60) ?? phoneFallback() };
}

function serverInfo(r: Partial<LocalServerInfo> | null | undefined): LocalServerInfo {
  const info: LocalServerInfo = { supported: r?.supported === true, running: r?.running === true };
  const version = text(r?.version);
  const ip = text(r?.ip);
  const error = text(r?.error);
  if (version) info.version = version;
  if (ip) info.ip = ip;
  if (r?.vpn === true) info.vpn = true;
  if (error) info.error = error;
  if (r?.binary === 'ready' || r?.binary === 'outdated' || r?.binary === 'missing') info.binary = r.binary;
  if (typeof r?.downloadBytes === 'number' && r.downloadBytes > 0) info.downloadBytes = r.downloadBytes;
  const pin = text(r?.pinVersion);
  if (pin) info.pinVersion = pin;
  if (r?.downloading === true) info.downloading = true;
  if (typeof r?.downloadPercent === 'number' && r.downloadPercent >= 0 && r.downloadPercent <= 100) info.downloadPercent = Math.round(r.downloadPercent);
  if (r?.mobileData === true) info.mobileData = true;
  return info;
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const ATV_PORT = 8095;
const phoneFallback = () => t('history.phone');

/** Well-formed entries only, one per IP. */
function ompTvs(v: unknown): FoundOmpTv[] {
  const out: FoundOmpTv[] = [];
  if (!Array.isArray(v)) return out;
  for (const item of v) {
    if (!item || typeof item !== 'object' || typeof item.ip !== 'string' || !IPV4.test(item.ip)) continue;
    if (out.some((o) => o.ip === item.ip)) continue;
    const port = Number.isInteger(item.port) && item.port > 0 && item.port < 65536 ? item.port : ATV_PORT;
    out.push({ ip: item.ip, port, name: text(item.name) ?? 'Android TV', version: text(item.version) ?? '' });
  }
  return out;
}

/** Well-formed cast entries only, one per IP. */
function castTvs(v: unknown): FoundCastTv[] {
  const out: FoundCastTv[] = [];
  if (!Array.isArray(v)) return out;
  for (const item of v) {
    if (!item || typeof item !== 'object' || typeof item.ip !== 'string' || !IPV4.test(item.ip)) continue;
    if (out.some((o) => o.ip === item.ip)) continue;
    const tv: FoundCastTv = { ip: item.ip, name: text(item.name) ?? 'Android TV' };
    const model = text(item.model);
    if (model) tv.model = model;
    out.push(tv);
  }
  return out;
}

export const native: OmpNativeApi = {
  available,

  async discoverTvs(timeoutMs) {
    if (!plugin) return [];
    const r = await plugin.discoverTvs({ timeoutMs });
    return r.tvs ?? [];
  },

  async discoverOmpTvs(timeoutMs, group) {
    if (!plugin) return [];
    const r = await plugin.discoverOmpTvs(group ? { timeoutMs, group } : { timeoutMs });
    return ompTvs(r?.tvs);
  },

  async discoverCastTvs(timeoutMs, group) {
    if (!plugin) return [];
    const r = await plugin.discoverCastTvs(group ? { timeoutMs, group } : { timeoutMs });
    return castTvs(r?.tvs);
  },

  async stopDiscovery(group) {
    if (!plugin || !group) return;
    await plugin.stopDiscovery({ group }).catch(() => {});
  },

  async probePorts(ip, ports, timeoutMs) {
    if (!plugin) return [];
    const r = await plugin.probePorts({ ip, ports, timeoutMs });
    return Array.isArray(r?.open) ? r.open.filter((p): p is number => typeof p === 'number' && ports.indexOf(p) >= 0) : [];
  },

  async scanLan(ports, timeoutMs) {
    if (!plugin) return unavailable();
    const r = await plugin.scanLan(timeoutMs ? { ports, timeoutMs } : { ports });
    if (r?.lan === false) return null;
    const out: { ip: string; port: number }[] = [];
    if (Array.isArray(r?.hits)) {
      r.hits.forEach((h: unknown) => {
        const o = h && typeof h === 'object' ? (h as { ip?: unknown; port?: unknown }) : {};
        if (typeof o.ip === 'string' && typeof o.port === 'number' && ports.indexOf(o.port) >= 0) out.push({ ip: o.ip, port: o.port });
      });
    }
    return out;
  },

  async phoneIdentity() {
    if (!plugin) return { name: phoneFallback(), model: '' };
    try {
      const r = await plugin.phoneName();
      return { name: text(r?.name?.trim()) ?? phoneFallback(), model: text(r?.model?.trim()) ?? '' };
    } catch {
      return { name: phoneFallback(), model: '' };
    }
  },
  async phoneName() {
    const id = await this.phoneIdentity();
    return id.name;
  },

  tvConnect(ip, register, preferPort) {
    if (!plugin) return unavailable();
    const o: { ip: string; register: string; preferPort?: number } = { ip, register: JSON.stringify(register) };
    if (preferPort) o.preferPort = preferPort;
    return plugin.tvConnect(o);
  },

  setCleartextHosts(hosts) {
    if (!plugin?.setCleartextHosts) return Promise.resolve();
    return plugin.setCleartextHosts({ hosts });
  },

  trustTvCert(host, fingerprint) {
    if (!plugin?.trustTvCert) return unavailable();
    return plugin.trustTvCert({ host, fingerprint });
  },

  tvSend(message) {
    if (!plugin) return unavailable();
    return plugin.tvSend({ json: JSON.stringify(message) });
  },

  onTvMessage(cb) {
    if (!plugin) return noop;
    return listen(() =>
      plugin.addListener('tvMessage', (e) => {
        const msg = parse(e.json);
        if (msg !== null) cb(msg);
      }),
    );
  },

  onTvClosed(cb) {
    if (!plugin) return noop;
    return listen(() => plugin.addListener('tvClosed', (e) => cb(e.reason)));
  },

  pointerConnect(socketPath) {
    if (!plugin) return unavailable();
    return plugin.pointerConnect({ url: socketPath });
  },

  pointerSend(frame) {
    if (!plugin) return unavailable();
    return plugin.pointerSend({ frame });
  },

  tvDisconnect() {
    if (!plugin) return unavailable();
    return plugin.tvDisconnect();
  },

  wakeOnLan(mac, ip, broadcast) {
    if (plugin && typeof plugin.wakeOnLan === 'function') {
      const o: { mac: string; ip: string; broadcast?: string } = { mac, ip };
      if (broadcast) o.broadcast = broadcast;
      return logged('wakeOnLan', plugin.wakeOnLan(o));
    }
    const udp = browserUdpSend();
    if (!udp) return unavailable();
    return sendWake(mac, ip, broadcast, udp);
  },

  async irHardware() {
    if (!plugin || typeof plugin.irHardware !== 'function') return { transmit: false, receive: false };
    try {
      const r = await plugin.irHardware();
      return { transmit: r.transmit === true, receive: r.receive === true };
    } catch {
      return { transmit: false, receive: false };
    }
  },

  irTransmit(frequency, pulses) {
    if (!plugin || typeof plugin.irTransmit !== 'function') return unavailable();
    return plugin.irTransmit({ frequency: frequency > 0 ? frequency : 38000, pulses });
  },

  async irLearn() {
    if (!plugin || typeof plugin.irLearn !== 'function') return null;
    const r = await plugin.irLearn();
    const pulses = Array.isArray(r.pulses) ? r.pulses.filter((n) => typeof n === 'number') : [];
    const frequency = typeof r.frequency === 'number' ? r.frequency : 0;
    if (pulses.length < 2) return null;
    return { frequency, pulses };
  },

  async samsungClick(ip, path, body) {
    if (!plugin || typeof plugin.samsungClick !== 'function') return unavailable();
    const r = await plugin.samsungClick({ ip, path, body });
    return { message: typeof r.message === 'string' ? r.message : '' };
  },

  async discoverNetTvs(timeoutMs) {
    if (!plugin || typeof plugin.discoverNetTvs !== 'function') return [];
    const r = await plugin.discoverNetTvs({ timeoutMs });
    const list = Array.isArray(r.tvs) ? r.tvs : [];
    const out: FoundNetTv[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const o = item as { ip?: unknown; kind?: unknown; name?: unknown; mac?: unknown };
      if (typeof o.ip !== 'string' || (o.kind !== 'lg' && o.kind !== 'samsung' && o.kind !== 'google')) continue;
      const row: FoundNetTv = { ip: o.ip, kind: o.kind, name: typeof o.name === 'string' && o.name ? o.name : o.ip };
      if (typeof o.mac === 'string') row.mac = o.mac;
      out.push(row);
    }
    return out;
  },

  async discoverLearners(timeoutMs) {
    if (!plugin || typeof plugin.discoverLearners !== 'function') return [];
    const r = await plugin.discoverLearners({ timeoutMs });
    const list = Array.isArray(r.devices) ? r.devices : [];
    const out: FoundLearner[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const o = item as { ip?: unknown; port?: unknown; name?: unknown };
      if (typeof o.ip !== 'string' || typeof o.port !== 'number') continue;
      out.push({ ip: o.ip, port: o.port, name: typeof o.name === 'string' ? o.name : o.ip });
    }
    return out;
  },

  openExternal(url, mime) {
    if (!plugin) return unavailable();
    return logged('openExternal', plugin.openExternal({ url, mime }));
  },

  async player2160() {
    if (!plugin || typeof plugin.player2160 !== 'function') return null;
    try {
      const r = await plugin.player2160();
      return r && typeof r.package === 'string' && r.package ? r.package : null;
    } catch {
      return null;
    }
  },

  async player2160Version() {
    if (!plugin || typeof plugin.player2160 !== 'function') return null;
    try {
      const r = await plugin.player2160();
      const v = r && typeof r.version === 'string' ? r.version.trim() : '';
      return /^v?\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(v) ? v : null;
    } catch {
      return null;
    }
  },

  open2160(o) {
    if (!plugin) return unavailable();
    if (typeof plugin.open2160 !== 'function') return Promise.resolve(null);
    return plugin.open2160(o).then(sanitizeP2160, (e) => {
      if (e && e.code === 'UNIMPLEMENTED') return null;
      return logged('open2160', Promise.reject(e));
    });
  },
  async embedded2160() {
    if (!plugin || typeof plugin.player2160 !== 'function') return false;
    try {
      const r = await plugin.player2160();
      return !!r && r.embedded === true;
    } catch {
      return false;
    }
  },
  playEmbedded2160(o) {
    if (!plugin || typeof plugin.playEmbedded2160 !== 'function') return Promise.resolve(null);
    return plugin.playEmbedded2160(o).then(sanitizeP2160, (e) => {
      if (e && e.code === 'UNIMPLEMENTED') return null;
      return logged('playEmbedded2160', Promise.reject(e));
    });
  },

  async audioPrepare() {
    if (!plugin || typeof plugin.audioPrepare !== 'function') return;
    try {
      await plugin.audioPrepare();
    } catch {
      /* denied, or an older app: playback still starts */
    }
  },

  audioPlay(o) {
    if (!plugin || typeof plugin.audioPlay !== 'function') return Promise.resolve(null);
    return plugin.audioPlay(o).then(audioStateOf, (e) => {
      if (e && e.code === 'UNIMPLEMENTED') return null;
      return logged('audioPlay', Promise.reject(e));
    });
  },

  audioControl(o) {
    if (!plugin || typeof plugin.audioControl !== 'function') return Promise.resolve(null);
    return plugin.audioControl(o).then(audioStateOf, (e) => {
      if (e && e.code === 'UNIMPLEMENTED') return null;
      return logged('audioControl', Promise.reject(e));
    });
  },

  async audioState() {
    if (!plugin || typeof plugin.audioState !== 'function') return null;
    try {
      return audioStateOf(await plugin.audioState());
    } catch {
      return null;
    }
  },

  onAudio(cb) {
    if (!plugin) return noop;
    return listen(() => plugin.addListener('audio', (e) => {
      const s = audioStateOf(e);
      if (s) cb(s);
    }));
  },

  async takePendingAudioOpen() {
    if (!plugin || typeof plugin.takePendingAudioOpen !== 'function') return null;
    try {
      const r = await plugin.takePendingAudioOpen();
      return r && typeof r.hash === 'string' && r.hash ? r.hash : null;
    } catch {
      return null;
    }
  },

  onAudioOpen(cb) {
    if (!plugin) return noop;
    return listen(() => plugin.addListener('audioOpen', (e) => {
      const hash = e && typeof e.hash === 'string' ? e.hash : '';
      if (hash) cb(hash);
    }));
  },

  async downloadAndInstallApk(url, sha256, onProgress, apks, packageName) {
    if (!plugin) return unavailable();
    // awaited so that no early progress event is missed
    const handle = await plugin.addListener('apkProgress', (e) => onProgress(e.percent));
    const body: { url: string; sha256: string; apks?: ApkFiles; packageName?: string } = { url, sha256 };
    if (apks) body.apks = apks;
    if (packageName) body.packageName = packageName;
    try {
      await logged('downloadAndInstallApk', plugin.downloadAndInstallApk(body));
    } finally {
      void handle.remove();
    }
  },

  async deviceAbiKey() {
    if (!plugin) return unavailable();
    const r = await plugin.deviceAbiKey();
    return r && (r.key === 'arm64' || r.key === 'armv7') ? r.key : null;
  },

  async canInstallApks() {
    if (!plugin || typeof plugin.canInstallApks !== 'function') return true;
    try {
      const r = await plugin.canInstallApks();
      return !(r && r.granted === false);
    } catch {
      return true;
    }
  },

  async selfInstallEnabled() {
    if (!plugin || typeof plugin.canInstallApks !== 'function') return true;
    try {
      const r = await plugin.canInstallApks();
      return !(r && r.selfInstall === false);
    } catch {
      return true;
    }
  },

  async takePendingMagnet() {
    if (!plugin) return unavailable();
    const r = await plugin.takePendingMagnet();
    return r.link ?? null;
  },

  async takeNativeCrashes() {
    if (!plugin || typeof plugin.takeNativeCrashes !== 'function') return '';
    try {
      const r = await plugin.takeNativeCrashes();
      return r && r.text ? String(r.text) : '';
    } catch {
      return '';
    }
  },

  // A missing screenshot must never hold up a report, so the native callback is raced with a timeout.
  async takeScreenshot() {
    if (!plugin || typeof plugin.takeScreenshot !== 'function') return '';
    try {
      const r = await Promise.race([
        plugin.takeScreenshot(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
      const data = r && r.data ? String(r.data) : '';
      // Matches CRASH_SHOT_LIMIT in src/report/crash.ts: a bigger payload is dropped there anyway,
      // and the whole form must stay inside the body cap of /v1/crash.
      return data.startsWith('data:image/') && data.length <= 60000 ? data : '';
    } catch {
      return '';
    }
  },

  onMagnet(cb) {
    if (!plugin) return noop;
    return listen(() => plugin.addListener('magnetReceived', (e) => cb(e.link)));
  },

  async startPlayerServer(tvIp) {
    if (!plugin) return unavailable();
    const r = await plugin.startPlayerServer({ tvIp });
    return r.url;
  },

  stopPlayerServer() {
    if (!plugin) return unavailable();
    return plugin.stopPlayerServer();
  },

  queuePlayerCommands(cmds) {
    if (!plugin) return unavailable();
    return plugin.queuePlayerCommands({ json: JSON.stringify(cmds) });
  },

  onPlayerMessage(cb) {
    if (!plugin) return noop;
    return listen(() => plugin.addListener('playerMessage', (e) => cb(e.body)));
  },

  async localServerInfo() {
    if (!plugin) return { supported: false, running: false };
    return serverInfo(await plugin.localServerInfo());
  },

  async startLocalServer() {
    if (!plugin) return unavailable();
    return serverInfo(await logged('startLocalServer', plugin.startLocalServer()));
  },

  stopLocalServer() {
    if (!plugin) return unavailable();
    return plugin.stopLocalServer();
  },

  async downloadLocalServer(onProgress) {
    if (!plugin) return unavailable();
    // awaited so that no early progress event is missed
    const handle = await plugin.addListener('localServerDownload', (e) => {
      if (e.phase === 'verify') onProgress({ phase: 'verify' });
      else if (typeof e.percent === 'number') onProgress({ phase: 'download', percent: Math.max(0, Math.min(100, Math.round(e.percent))) });
    });
    try {
      return serverInfo(await plugin.downloadLocalServer());
    } finally {
      void handle.remove();
    }
  },

  cancelLocalServerDownload() {
    if (!plugin) return unavailable();
    return plugin.cancelLocalServerDownload();
  },

  async localServerCache() {
    if (!plugin) return unavailable();
    const r = await plugin.localServerCache();
    return typeof r.usedBytes === 'number' && r.usedBytes > 0 ? r.usedBytes : 0;
  },

  async clearLocalServerCache() {
    if (!plugin) return unavailable();
    await plugin.clearLocalServerCache();
  },

  async localIpv4() {
    if (!plugin) return null;
    const r = await plugin.localIpv4();
    return text(r.ip) ?? null;
  },

  async wifiHint() {
    if (!plugin || !plugin.wifiHint) return { available: false, ssid: null };
    try {
      const r = await plugin.wifiHint();
      const ssid = text(r.ssid) ?? null;
      return { available: r.available === true, ssid: ssid };
    } catch (e) {
      return { available: false, ssid: null };
    }
  },

  async wifiCurrent() {
    return readWifiCurrent(false);
  },

  async requestWifiName() {
    return readWifiCurrent(true);
  },

  async rpcSetEnabled(on) {
    if (!plugin) return null;
    return rpcInfo(await logged('rpcSetEnabled', plugin.rpcSetEnabled({ on })));
  },

  async rpcInfo() {
    if (!plugin) return null;
    return rpcInfo(await plugin.rpcInfo());
  },

  onLocalServerState(cb) {
    if (!plugin) return noop;
    return listen(() =>
      plugin.addListener('localServerState', (e) => {
        const state: LocalServerState = { running: e.running === true };
        const error = text(e.error);
        if (error) state.error = error;
        cb(state);
      }),
    );
  },

  async http(req) {
    if (!plugin) return unavailable();
    const r = await plugin.http(req);
    return {
      status: typeof r?.status === 'number' ? r.status : 0,
      url: text(r?.url) ?? req.url,
      text: typeof r?.text === 'string' ? r.text : '',
      // a passed Cloudflare check ('browser' | 'flaresolverr'): src/sources/http.ts logs it
      ...((r as { cloudflare?: unknown } | undefined)?.cloudflare ? { cloudflare: (r as { cloudflare?: unknown }).cloudflare } : {}),
      // the cf-mitigated header: src/sources/site.ts writes it to the journal with a Cloudflare / login failure
      ...(typeof (r as { cfMitigated?: unknown } | undefined)?.cfMitigated === 'string'
        ? { cfMitigated: (r as { cfMitigated: string }).cfMitigated }
        : {}),
    } as HttpResponse;
  },

  httpClearCookies(url) {
    if (!plugin) return unavailable();
    return plugin.httpClearCookies({ url });
  },

  async secretGet(key) {
    if (!plugin) return unavailable();
    const r = await plugin.secretGet({ key });
    return typeof r?.value === 'string' ? r.value : null;
  },

  secretSet(key, value) {
    if (!plugin) return unavailable();
    return plugin.secretSet({ key, value });
  },

  secretDelete(key) {
    if (!plugin) return unavailable();
    return plugin.secretDelete({ key });
  },

  billingRefresh(deviceId, stale) {
    if (!plugin) return unavailable();
    return plugin.billingRefresh({ deviceId, stale });
  },

  async billingAdopt(refreshToken) {
    if (!plugin) return unavailable();
    const r = await plugin.billingAdopt({ refreshToken });
    return { volatile: !!(r && r.volatile) };
  },

  async billingStatus() {
    if (!plugin) return unavailable();
    const r = await plugin.billingStatus();
    // unknown counts as present: never drop a binding on a doubtful answer
    return { present: !r || r.present !== false, volatile: !!(r && r.volatile) };
  },

  billingForget() {
    if (!plugin) return unavailable();
    return plugin.billingForget();
  },

  shareText(o) {
    if (!plugin) return unavailable();
    return logged('shareText', plugin.shareText(o));
  },

  async shareMessage(o) {
    if (plugin && typeof plugin.shareMessage === 'function') {
      await logged('shareMessage', plugin.shareMessage({ text: o.text, title: o.title, subject: o.subject }));
      return 'sheet';
    }
    const nav = typeof navigator === 'undefined' ? null : navigator;
    if (nav && typeof nav.share === 'function') {
      await nav.share({ text: o.text, title: o.title || o.subject });
      return 'sheet';
    }
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      await nav.clipboard.writeText(o.text);
      return 'copied';
    }
    return unavailable();
  },

  setLanguage(lang) {
    if (!plugin) return Promise.resolve();
    // an older APK has no such method: the native copy just stays as it was
    try {
      return plugin.setLanguage({ lang }).then(noop, noop);
    } catch {
      return Promise.resolve();
    }
  },

  setOrientation(mode) {
    if (!plugin || typeof plugin.setOrientation !== 'function') return Promise.resolve();
    try {
      return plugin.setOrientation({ mode }).then(noop, noop);
    } catch {
      return Promise.resolve();
    }
  },

  setHwVolume(on) {
    if (!plugin || typeof plugin.setHwVolume !== 'function') return Promise.resolve();
    try {
      return plugin.setHwVolume({ on }).then(noop, noop);
    } catch {
      return Promise.resolve();
    }
  },

  cloudflareVisible(req) {
    if (!plugin) return unavailable();
    return plugin.cloudflareVisible(req);
  },

  async cloudflareClearance(url) {
    if (!plugin) return null;
    const r = await plugin.cloudflareClearance({ url });
    return r && typeof r.until === 'number' && isFinite(r.until) ? r.until : null;
  },

  async cloudflareWatch(target) {
    if (!plugin) return;
    await plugin.cloudflareWatch(
      target ? { url: target.url, token: target.token, notify: target.notify, ...(target.notifyLogin ? { notifyLogin: target.notifyLogin } : {}) } : {},
    );
  },

  siteBrowserLogin(req) {
    if (!plugin) return unavailable();
    return plugin.siteBrowserLogin(req);
  },

  async pairedTv(target) {
    if (!plugin) return;
    await plugin.pairedTv(target ? { url: target.url, token: target.token } : {});
  },

  async siteSessionSend(o) {
    if (!plugin) return unavailable();
    const r = await plugin.siteSessionSend(o);
    const status = r && typeof r.status === 'number' ? r.status : 0;
    const data = r && r.data && typeof r.data === 'object' ? (r.data as { [k: string]: unknown }) : null;
    const missing = r && Array.isArray(r.missing) ? r.missing.filter((x): x is string => typeof x === 'string') : [];
    return { status, data, missing };
  },

  async cloudflarePending() {
    if (!plugin) return null;
    const r = await plugin.cloudflarePending();
    return tvRequest(r && r.request);
  },

  async cloudflareDecline(id) {
    if (!plugin) return;
    await plugin.cloudflareDecline({ id });
  },

  onCloudflareRequest(cb) {
    if (!plugin) return noop;
    return listen(() =>
      plugin.addListener('cloudflareRequest', (e) => {
        const r = tvRequest(e);
        if (r) cb(r);
      }),
    );
  },
};

/** HTTP for the built-in search sources (src/sources); rejects off-device. */
export const sourceHttp: SourceHttp = createSourceHttp(
  (req) => native.http(req),
  (url) => native.httpClearCookies(url),
);

/** The OMP subscription's refresh token in the app (Keystore); null off-device (the browser build keeps it itself). */
export const nativeBilling: NativeBilling | null = available
  ? {
      refresh: (deviceId, stale) => native.billingRefresh(deviceId, stale),
      adopt: (refreshToken) => native.billingAdopt(refreshToken),
      status: () => native.billingStatus(),
      forget: () => native.billingForget(),
      name: () => native.phoneName(),
    }
  : null;

/** Keystore-encrypted storage for tracker logins; rejects off-device. */
export const secrets: SecretStore = createSecretStore({
  get: (key) => native.secretGet(key).then((value) => ({ value })),
  set: (key, value) => native.secretSet(key, value),
  delete: (key) => native.secretDelete(key),
});
