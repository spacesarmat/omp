import { createBridge, type DesktopBridge } from './bridge';
import { createServerApi, EMBEDDED_SERVER_ORIGIN, type ServerApi, type ServerHandle } from './server';
import { createPlayerApi } from './player';
import { createUpdateApi, updateInfoFromPackage } from './update';
import { currentTargetPlatform, TargetPlatform } from './platform';
import { createSecretStore, createSourceHttp, type NativeHttpRequest } from '../../../src/sources/http';
import type { NativeBilling, SecretStore, SourceHttp } from '../../../src/sources/types';
import type { LocalDownloadProgress, LocalServerInfo, LocalServerState, OmpNativeApi } from '../../../mobile/src/platform/native';
import { t } from '../../../src/i18n';
import { browserUdpSend, sendWake } from '../../../mobile/src/tv/power/wol';

export interface DesktopNative {
  native: OmpNativeApi;
  sourceHttp: SourceHttp;
  nativeBilling: NativeBilling | null;
  secrets: SecretStore;
  serverApi: ServerApi;
}

type SecretStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const memorySecrets = new Map<string, string>();

function secretsStorage(): SecretStorage {
  if (typeof localStorage !== 'undefined') return localStorage;
  return {
    getItem: (key) => memorySecrets.get(key) ?? null,
    setItem: (key, value) => void memorySecrets.set(key, value),
    removeItem: (key) => void memorySecrets.delete(key),
  };
}

function localInfo(handle: ServerHandle, installed: boolean, platformPin?: string): LocalServerInfo {
  const info: LocalServerInfo = {
    supported: true,
    running: handle.status === 'ready',
    binary: installed ? 'ready' : 'missing',
    pinVersion: 'MatriX.152',
    ip: '127.0.0.1',
    error: handle.error,
  };
  // The literal above is the Windows pin and the anchor the TorrServer bump rewrites, and it is what a
  // build without the Rust side (browser preview, tests) can know. On a real desktop the Rust side
  // reports the asset of this exact target, and macOS and Linux are pinned separately.
  if (platformPin) info.pinVersion = platformPin;
  return info;
}

export function createDesktopNative(bridge: DesktopBridge = createBridge()): DesktopNative {
  const serverApi = createServerApi(bridge);
  const playerApi = createPlayerApi(bridge);
  const updateApi = createUpdateApi(bridge);
  const stateListeners = new Set<(state: LocalServerState) => void>();
  const emit = (running: boolean, error?: string) => {
    for (const listener of stateListeners) listener({ running, error });
  };
  const http = (request: NativeHttpRequest & { bodyBase64?: string; contentType?: string }) =>
    bridge.invoke<{ status: number; base64: string; url?: string; text?: string }>('native_http', { request });
  const clearCookies = (url: string) => bridge.invoke<void>('native_http_clear_cookies', { url });
  const sourceHttp = createSourceHttp(http, clearCookies);
  const storage = secretsStorage();
  const secrets = createSecretStore({
    get: async (key) => ({ value: storage.getItem(`omp.desktop.secret.${key}`) }),
    set: async (key, value) => void storage.setItem(`omp.desktop.secret.${key}`, value),
    delete: async (key) => void storage.removeItem(`omp.desktop.secret.${key}`),
  });

  let platformPin: string | undefined;
  let pinSettled = false;
  // Asked for by the read path only, so the adapter constructor keeps making no bridge calls of its
  // own. Once resolved it is cached, and the mutating calls below use the cached value without waiting.
  const requestPin = (): Promise<string | undefined> => {
    if (pinSettled) return Promise.resolve(platformPin);
    return bridge.invoke<string>('server_pin_version').then(
      (value) => {
        if (typeof value === 'string' && value) {
          platformPin = value;
          pinSettled = true;
        }
        return platformPin;
      },
      () => {
        // No Rust side in the browser preview and in tests: the literal in localInfo stays.
        return platformPin;
      },
    );
  };

  // The read path waits for the pin only briefly: if the bridge never answers, server state
  // reconciliation must not stall behind optional metadata, and the cache stays unsettled so a later
  // read can try again.
  const waitPin = (): Promise<string | undefined> => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), 250);
    void requestPin().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(undefined);
      },
    );
  });

  const core: Record<string, unknown> = {
    available: false,
    discoverTvs: async () => [],
    discoverOmpTvs: async () => [],
    discoverCastTvs: async () => [],
    scanLan: async () => null,
    phoneIdentity: async () => ({ name: 'OMP Desktop', model: '' }),
    phoneName: async () => 'OMP Desktop',
    localIpv4: async () => null,
    wifiHint: async () => ({ available: false, ssid: null }),
    wifiCurrent: async () => ({ kind: 'unsupported', ssid: null }),
    requestWifiName: async () => ({ kind: 'unsupported', ssid: null }),
    player2160: async () => null,
    player2160Version: async () => null,
    embedded2160: async () => false,
    audioState: async () => null,
    takePendingAudioOpen: async () => null,
    takePendingMagnet: async () => null,
    takeNativeCrashes: async () => '',
    // No window capture here: the desktop build reports text only. A capture would need a Tauri
    // screenshot command, and the report must not wait for one that does not exist.
    takeScreenshot: async () => '',
    takePendingUpdateResult: () => updateApi.takePendingUpdateResult(),
    deviceAbiKey: async () => null,
    canInstallApks: async () => bridge.invoke<boolean>('update_supported'),
    downloadAndInstallApk: async (url: string, sha256: string, onProgress: (percent: number) => void) => {
      const platform = currentTargetPlatform();
      if (platform !== TargetPlatform.WindowsX64 && platform !== TargetPlatform.MacOsX64 && platform !== TargetPlatform.MacOsArm64 && platform !== TargetPlatform.LinuxX64 && platform !== TargetPlatform.LinuxArm64) {
        throw new Error('unsupported update target');
      }
      const info = updateInfoFromPackage(url, sha256);
      await updateApi.updateDownload(info);
      onProgress(50);
      await updateApi.updateApply(info);
      onProgress(100);
    },
    localServerCache: async () => 0,
    rpcSetEnabled: async () => null,
    rpcInfo: async () => null,
    localServerInfo: async () => {
      const [handle, installed, pin] = await Promise.all([
        serverApi.serverStatus(),
        bridge.invoke<boolean>('server_binary_installed'),
        waitPin(),
      ]);
      return localInfo(handle, installed, pin);
    },
    startLocalServer: async () => {
      // No await for the pin here: this call has already changed the process state, and waiting for
      // optional metadata would let a concurrent stop publish first and would leave the caller with
      // neither a result nor a state event if the lookup never settled.
      const handle = await serverApi.serverStart({ mode: 'embedded', origin: EMBEDDED_SERVER_ORIGIN });
      const info = localInfo(handle, true, platformPin);
      void requestPin();
      emit(info.running, info.error);
      return info;
    },
    stopLocalServer: async () => {
      await serverApi.serverStop();
      emit(false);
    },
    downloadLocalServer: async (onProgress: (progress: LocalDownloadProgress) => void) => {
      onProgress({ phase: 'verify' });
      const handle = await serverApi.serverUpdate();
      const info = localInfo(handle, true, platformPin);
      void requestPin();
      emit(info.running, info.error);
      return info;
    },
    cancelLocalServerDownload: async () => undefined,
    clearLocalServerCache: async () => undefined,
    onLocalServerState: (listener: (state: LocalServerState) => void) => {
      stateListeners.add(listener);
      return () => void stateListeners.delete(listener);
    },
    http,
    httpClearCookies: clearCookies,
    playerControl: (action: string) => playerApi.playerControl(action),
    openExternal: async (url: string, mime: string) => {
      if (!mime.startsWith('video/')) {
        window.open(url, '_blank', 'noopener');
        return;
      }
      const status = await playerApi.playerOpen({ url });
      if (status.state === 'error') throw new Error(status.error || 'player launch failed');
    },
    shareText: async ({ name, text }: { name: string; text: string }) => {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      URL.revokeObjectURL(url);
    },
    shareMessage: async ({ text }: { text: string }) => {
      await navigator.clipboard.writeText(text);
      return 'copied';
    },
    setLanguage: async () => undefined,
    setOrientation: async () => undefined,
    setCleartextHosts: async () => undefined,
    wakeOnLan: async (mac: string, ip: string, broadcast?: string) => {
      const udp = browserUdpSend();
      if (!udp) throw new Error(t('remote.wolNeedApp'));
      await sendWake(mac, ip, broadcast, udp);
    },
    irHardware: async () => ({ transmit: false, receive: false }),
    irLearn: async () => null,
    discoverNetTvs: async () => [],
    discoverLearners: async () => [],
    cloudflareClearance: async () => null,
  };
  const native = new Proxy(core, {
    get(target, property) {
      if (property in target) return target[property as string];
      if (typeof property === 'string' && property.startsWith('on')) return () => () => undefined;
      return () => Promise.resolve(undefined);
    },
  }) as unknown as OmpNativeApi;

  return { native, sourceHttp, nativeBilling: null, secrets, serverApi };
}

const desktop = createDesktopNative();
export const native = desktop.native;
export const sourceHttp = desktop.sourceHttp;
export const nativeBilling = desktop.nativeBilling;
export const secrets = desktop.secrets;

export function rawPlugin(): unknown {
  return null;
}

export const onlyAndroid = () => t('errors.onlyAndroid');
