import { useEffect, useRef, useState } from 'preact/hooks';
import { Sheet } from './Sheet';
import { native } from '../platform/native';
import { dismissPrompt, skipVersion } from '../../../src/store/updates';
import { APP_VERSION } from '../../../src/version';
import { apkFor, updateNotes, updateTitle } from '../../../src/lib/updateInfo';
import type { ApkAbi, UpdateInfo } from '../../../src/lib/updateInfo';
import { t, fmtNumber } from '../../../src/i18n';
import { STORE_BUILD } from '../../../src/storeMode';

export type ApkInstaller = (
  url: string,
  sha256: string,
  onProgress: (percent: number) => void,
  apks?: UpdateInfo['apks'],
) => Promise<void>;
let installer: ApkInstaller | null = null;

/** Replaces the APK installer (tests); null restores the native one. */
export function setApkInstaller(fn: ApkInstaller | null): void {
  installer = fn;
}

export type AbiKeyReader = () => Promise<ApkAbi | null>;
let abiKeyReader: AbiKeyReader | null = null;

/** Replaces the device ABI query (tests); null restores the native one. */
export function setAbiKeyReader(fn: AbiKeyReader | null): void {
  abiKeyReader = fn;
}

export type InstallPermission = () => Promise<boolean>;
let installPermission: InstallPermission | null = null;

/** Replaces the «unknown apps» permission query (tests); null restores the native one. */
export function setInstallPermission(fn: InstallPermission | null): void {
  installPermission = fn;
}

export type SelfInstallReader = () => Promise<boolean>;
let selfInstallReader: SelfInstallReader | null = null;

/** Replaces the store-channel query (tests); null restores the native one. */
export function setSelfInstallReader(fn: SelfInstallReader | null): void {
  selfInstallReader = fn;
}

const RUSTORE_LISTING = 'https://www.rustore.ru/catalog/app/com.spacesarmat.omp';

export function describeInstallError(e: unknown): string {
  const m = e && typeof e === 'object' ? (e as { message?: unknown }).message : e;
  const msg = typeof m === 'string' ? m : '';
  if (e && typeof e === 'object' && (e as { code?: unknown }).code === 'omp' && msg) return msg;
  if (/[А-Яа-яЁё]/.test(msg)) return msg;
  return t('update.installFailed') + (msg ? ': ' + msg : '');
}

function formatMb(bytes: number): string {
  return fmtNumber(bytes / 1048576, 1) + ' ' + t('common.mb');
}

export function UpdateSheet({ info }: { info: UpdateInfo }) {
  const [busy, setBusy] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState('');
  const running = useRef(false);
  const busyRef = useRef(false);
  busyRef.current = busy || launching;
  // with per-ABI APKs in the feed the size is shown once the device's APK is known (undefined = not yet / unknown)
  const [abiKey, setAbiKey] = useState<ApkAbi | null | undefined>(info.apks ? undefined : null);

  useEffect(() => {
    if (!info.apks) return;
    let dead = false;
    (abiKeyReader ?? native.deviceAbiKey.bind(native))().then(
      (k) => { if (!dead) setAbiKey(k); },
      () => {},
    );
    return () => { dead = true; };
  }, [info]);
  const size = !info.apks ? info.ipkSize : abiKey === undefined ? 0 : apkFor(info, abiKey).size;

  useEffect(() => {
    if (!launching) return;
    const t = setTimeout(() => setLaunching(false), 5000);
    return () => clearTimeout(t);
  }, [launching]);

  // the permission is not given yet: what Android is about to ask, before its page opens
  const [asking, setAsking] = useState(false);
  // store channel (RuStore): in-app install is forbidden, offer the store listing instead. In the store build it
  // is the channel by definition - a phone that happens to allow installing APKs must not turn this build into a
  // sideload loader, which is what the store rules forbid
  const [storeChannel, setStoreChannel] = useState(STORE_BUILD);

  useEffect(() => {
    if (STORE_BUILD) return;
    let dead = false;
    (selfInstallReader ?? native.selfInstallEnabled.bind(native))().then(
      (en) => { if (!dead) setStoreChannel(!en); },
      () => {},
    );
    return () => { dead = true; };
  }, []);

  async function install(explained = false) {
    if (running.current) return;
    running.current = true;
    if (!explained) {
      let granted = true;
      try {
        granted = await (installPermission ?? native.canInstallApks.bind(native))();
      } catch {
        granted = true;
      }
      if (!granted) {
        running.current = false;
        setAsking(true);
        return;
      }
    }
    setAsking(false);
    running.current = true;
    setError('');
    setPct(null);
    setBusy(true);
    try {
      await (installer ?? native.downloadAndInstallApk.bind(native))(
        info.ipkUrl,
        info.ipkHash,
        (p) => setPct(typeof p === 'number' && isFinite(p) ? Math.max(0, Math.min(100, Math.round(p))) : null),
        info.apks,
      );
      setLaunching(true);
    } catch (e) {
      setError(describeInstallError(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const locked = busy || launching;
  return (
    <Sheet label={t('update.sheetLabel')} testId="PD11" onClose={() => !locked && dismissPrompt()} onBack={() => !busyRef.current && dismissPrompt()}>
      <div class="m-sheet-title">{updateTitle(info.version, APP_VERSION)}</div>
      <div class="m-muted m-small">
        {t('update.current', { version: APP_VERSION })}
        {size > 0 ? ' · ' + formatMb(size) : ''}
      </div>
      {updateNotes(info, 'phone').length > 0 && (
        <ul class="m-notes m-sheet-scroll">
          {updateNotes(info, 'phone').slice(0, 8).map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {busy && (
        <div class="m-field">
          <div>{pct !== null ? t('update.hb.downloadingPct', { p: pct }) : t('update.hb.downloading')}</div>
          <span class="m-bar-track">
            <span class="m-bar-fill" style={{ width: (pct ?? 0) + '%' }} />
          </span>
        </div>
      )}
      {launching && <div>{t('update.launching')}</div>}
      {error && (
        <div class="m-error" role="alert">
          {error}
        </div>
      )}
      {storeChannel ? (
        <div class="m-field">
          <div class="m-muted m-small">{t('update.storeChannel')}</div>
          <button
            type="button"
            class="m-btn m-btn-primary"
            disabled={locked}
            onClick={() => void native.openExternal(RUSTORE_LISTING, 'text/html')}
          >
            {t('update.openStore')}
          </button>
        </div>
      ) : asking ? (
        <div class="m-field" data-allow-hint role="alertdialog" aria-label={t('update.allowHint')}>
          <div class="m-hint-warn">{t('update.allowHint')}</div>
          <button type="button" class="m-btn m-btn-primary" onClick={() => void install(true)}>
            {t('update.allowGo')}
          </button>
          <button type="button" class="m-btn m-btn-secondary" onClick={() => setAsking(false)}>
            {t('common.cancel')}
          </button>
        </div>
      ) : (
        <button type="button" class="m-btn m-btn-primary" disabled={locked} onClick={() => void install()}>
          {t('common.install')}
        </button>
      )}
      <div class="m-sheet-row">
        <button type="button" class="m-btn m-btn-secondary" disabled={locked} onClick={dismissPrompt}>
          {t('common.later')}
        </button>
        <button type="button" class="m-btn m-btn-secondary" disabled={locked} onClick={() => skipVersion(info.version)}>
          {t('update.skip')}
        </button>
      </div>
      {!storeChannel && <div class="m-muted m-small">{t('update.permission')}</div>}
    </Sheet>
  );
}
