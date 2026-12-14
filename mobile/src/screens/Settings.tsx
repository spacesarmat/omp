import { useEffect, useState } from 'preact/hooks';
import { navigate } from '../nav';
import { FoundTvs } from '../ui/FoundTvs';
import { Icon } from '../ui/Icon';
import { showToast } from '../ui/toast';
import { TorrServerClient } from '../../../src/api/torrserver';
import { activeServer, client, serverHost } from '../../../src/store/servers';
import { activeTv } from '../tv/tvStore';
import { tvState } from '../tv/tvClient';
import { tvSearchOn, setTvSearch } from '../tv/phoneRpc';
import { STORE_BUILD, storeHiddenRoute } from '../../../src/storeMode';
import { tvOmpVersions, tvNeedsUpdate, tvOpensUpdate, openUpdateOnTv, type TvOmp } from '../tv/tvUpdate';
import { errorMessage } from '../../../src/api/http';
import { settings, updateSettings } from '../../../src/store/settings';
import { allowedBeta, checkForUpdate, latestUpdate, updateCheckDue, updatePrompt, type CheckResult } from '../../../src/store/updates';
import { updateFeedUrl, updateTitle } from '../../../src/lib/updateInfo';
import { privacyUrl } from '../../../src/lib/legalLinks';
import { clampLabelPx, isBetaBuild, PHONE_LABEL_PX } from '../../../src/testmode/active';
import { isBetaVersion, manualLatestHint } from '../../../src/lib/version';
import { APP_VERSION } from '../../../src/version';
import { shortDeviceName } from '../../../src/lib/releaseFileName';
import { phoneChangelog } from '../lib/phoneChangelog';
import { openWhatsNew } from '../../../src/store/whatsNew';
import { openOnboarding } from '../../../src/onboarding/gate';
import { resetHints } from '../../../src/onboarding/hints';
import { loadMonitorSettings } from '../../../src/monitor/settings';
import { lastSyncAt, lastSyncError, setSyncEnabled, syncEnabled } from '../../../src/store/deviceDb';
import { fetchSyncDevices, runDeviceSync, type SyncDeviceRow } from '../../../src/billing/deviceSyncClient';
import { onSyncV2Status, syncV2Status } from '../../../src/billing/syncV2Status';
import { PresenceCards } from './PresenceCards';
import { syncAgo } from '../../../src/billing/syncAgo';
import { hoursText } from '../monitor/text';
import { activeMethods, openDonate } from '../donate';
import { Sheet } from '../ui/Sheet';
import { billingSession, onBillingChange, seenAccount, type BillingAccount } from '../../../src/billing/session';
import { billingSignedOut, fetchBillingAccount } from '../../../src/sources/ompJackett';
import { phoneSourceContext } from '../searchContext';
import { t, tp, type LanguageSetting } from '../../../src/i18n';
import { LANGUAGE_NAMES } from '../../../src/i18n/languageNames';
import { ScreenHeader } from '../ui/ScreenHeader';
import { FaqDone } from '../ui/faqJump';
import { friendsShare } from '../share/text';
import { sendShare } from '../share/send';
import { phonePlayerName } from './videoPlayerSettings';
import { localServer, canRun } from '../server/localServer';
import { loadWifiPrefs, wifiPrefsVersion } from '../servers/wifiRun';
import { ReportRow } from './Advanced';
import { fmtBytes } from '../../../src/i18n';
import { clearAllImages, imageStoreStats } from '../../../src/lib/imageCache';

const YO = '\u0451';
const YE = '\u0435';

function foldSearch(s: string): string {
  return s.toLowerCase().replace(new RegExp(YO, 'g'), YE);
}

/** True when the settings search is empty or `text` contains every typed word. */
export function settingsHit(query: string, text: string): boolean {
  const words = foldSearch(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = foldSearch(text);
  return words.every((w) => hay.includes(w));
}

function testLabelPhone(): number {
  return clampLabelPx(settings.value.testLabelPhonePx, PHONE_LABEL_PX);
}

type Checker = (o: { manual: boolean; url?: string; minIntervalMs?: number }) => Promise<CheckResult>;
let checker: Checker | null = null;

/** Replaces the update check (tests); null restores the real one. */
export function setUpdateChecker(fn: Checker | null): void {
  checker = fn;
}

export function runUpdateCheck(o: { manual: boolean; url?: string; minIntervalMs?: number }): Promise<CheckResult> {
  return (checker ?? checkForUpdate)(o);
}

/** The phone's APK feed. Beta is asked from billing before the URL is chosen. */
export function phoneFeedUrl(): Promise<string> {
  return allowedBeta(settings.value.betaUpdates).then((beta) => updateFeedUrl(true, beta));
}

/** Automatic phone check. Billing is asked only when a check is actually due. */
export function runBackgroundPhoneUpdate(gap: number): Promise<CheckResult> {
  if (!updateCheckDue({ manual: false, minIntervalMs: gap })) return Promise.resolve('skipped');
  return phoneFeedUrl().then((url) => runUpdateCheck({ manual: false, url, minIntervalMs: gap }));
}

/** Under «Get beta versions». */
export const betaHint = (): string => t('settings.betaHint');
/** The badge next to a beta version. */
export const betaBadge = (): string => t('updateScreen.beta');

function Switch(p: { on: boolean; label: string; disabled?: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={p.on}
      aria-label={p.label}
      class={'m-switch' + (p.on ? ' on' : '')}
      disabled={p.disabled}
      onClick={p.onToggle}
    >
      <span class="m-switch-knob" />
    </button>
  );
}

const CHECK = 'M5 12l5 5l9-10';
const CHEVRON = 'M9 6l6 6l-6 6';
const LANGUAGES: LanguageSetting[] = ['system', 'ru', 'en'];

/** «Как в системе» / «Русский» / «English» in the current language. */
function languageName(v: LanguageSetting): string {
  return v === 'ru' || v === 'en' ? LANGUAGE_NAMES[v] : t('settings.language.system');
}

function billingDay(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n: number) => (n < 10 ? '0' : '') + n;
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear();
}

/** A name a person chose. Empty when the server is still named after its address. */
function chosenName(s: { name: string; url: string }): string {
  const host = serverHost(s.url);
  const name = (s.name || '').trim();
  if (!name || serverHost(name).toLowerCase() === host.toLowerCase()) return '';
  return name;
}

/** «Язык»: the row shows the setting, a sheet offers the three choices; a choice applies at once. */
function LanguageRow() {
  const [open, setOpen] = useState(false);
  const cur = settings.value.language;
  const title = t('settings.language.title');
  return (
    <>
      <button type="button" class="m-set-row m-set-pick tm" data-code="P11.7" data-row="language" onClick={() => setOpen(true)}>
        <span>{title}</span>
        <span class="m-muted">{languageName(cur)}</span>
        <Icon d={CHEVRON} size={20} />
      </button>
      {open && (
        <Sheet label={title} testId="PD01" onClose={() => setOpen(false)}>
          <div class="m-sheet-title">{title}</div>
          <div class="m-sub-pick" role="radiogroup" aria-label={title}>
            {LANGUAGES.map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={cur === v}
                class="m-opt tm"
                data-code={v === 'system' ? 'PD01.1' : v === 'ru' ? 'PD01.2' : 'PD01.3'}
                onClick={() => {
                  updateSettings({ language: v });
                  setOpen(false);
                }}
              >
                <span class="m-opt-name m-grow">{languageName(v)}</span>
                {cur === v && <Icon d={CHECK} size={20} />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** «Плеер для видео»: opens its own screen (the three options do not fit in a segment). */
function VideoPlayerRow() {
  return (
    <button type="button" class="m-set-row m-set-pick tm" data-code="P11.6" data-row="video-player" onClick={() => navigate({ name: 'videoPlayer' })}>
      <span>{t('player.videoPlayer')}</span>
      <span class="m-muted">{settings.value.phonePlayer === 'chooser' ? t('player.askShort') : phonePlayerName(settings.value.phonePlayer)}</span>
      <Icon d={CHEVRON} size={20} />
    </button>
  );
}

/**
 * Posters kept on the device. The memory cache dies with the app, so this is the part that saves traffic after a
 * restart - and the part a person may ask to give back when the phone runs out of room.
 */
function PosterStorageRow() {
  const [st, setSt] = useState<{ items: number; bytes: number; available: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    imageStoreStats().then((v) => {
      if (alive) setSt(v);
    });
    return () => {
      alive = false;
    };
  }, []);
  async function wipe() {
    setBusy(true);
    await clearAllImages();
    const next = await imageStoreStats();
    setSt(next);
    setBusy(false);
    showToast(t('settings.storageCleared'));
  }
  // a device that cannot keep anything has nothing: the same line as an empty cache, and no promise to clear
  const line = !st ? '' : st.items === 0 ? t('settings.storageEmpty') : tp('settings.storageSize', st.items, { size: fmtBytes(st.bytes) });
  return (
    <div class="m-set-row" data-row="poster-storage">
      <div class="m-set-text">
        <span>{t('settings.storageTitle')}</span>
        {line ? <span class="m-muted m-small">{line}</span> : null}
      </div>
      <button
        type="button"
        class="m-btn m-btn-secondary"
        disabled={busy || !st || !st.available || st.items === 0}
        onClick={() => void wipe()}
      >
        {t('settings.storageClear')}
      </button>
    </div>
  );
}

/** The TV search switch: the TV searches torrent sites through this phone (PhoneRpcService). */
function TvSearchRow() {
  const on = tvSearchOn.value;
  // the store build keeps this link for the account state only - its RPC handler rejects tracker search - so the
  // row must not promise a search it cannot do
  const title = STORE_BUILD ? t('settings.tvSearchStore') : t('settings.tvSearch');
  const hint = STORE_BUILD
    ? on
      ? t('settings.tvSearchStoreHint')
      : t('sources.state.off')
    : on
      ? t('settings.tvSearchHint')
      : t('settings.tvSearchOff');
  return (
    <div class="m-set-row tm" data-code="P11.4" data-row="tv-search-service">
      <div class="m-set-text">
        <span>{title}</span>
        <span class="m-muted m-small">{hint}</span>
      </div>
      <Switch on={on} label={title} onToggle={() => void setTvSearch(!on)} />
    </div>
  );
}

/** Installed and newest OMP on the connected TV. */
function useTvOmp(): { ready: boolean; v: TvOmp | null } {
  const connected = tvState.value === 'connected';
  const ip = activeTv.value ? activeTv.value.ip : '';
  const [v, setV] = useState<TvOmp | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setV(null);
    setReady(false);
    if (!connected) return;
    let alive = true;
    tvOmpVersions().then((r) => {
      if (!alive) return;
      setV(r);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [connected, ip]);
  return { ready, v };
}

/** OMP on the connected TV, only while a newer build exists. */
function TvOmpRow({ v }: { v: TvOmp | null }) {
  const [hint, setHint] = useState(false);
  if (!v || !v.installed || !tvNeedsUpdate(v)) return null;
  const installed = v.installed;
  const update = () => {
    const opens = tvOpensUpdate(installed);
    // older TV builds only open OMP: the update is started there by hand
    if (!opens) setHint(true);
    openUpdateOnTv().then(
      () => showToast(opens ? t('install.assistant.updateOpened') : t('install.assistant.ompOpened')),
      (e) => showToast(errorMessage(e)),
    );
  };
  return (
    <>
      <div class="m-set-row" data-row="tv-omp">
        <div class="m-set-text">
          <span>{t('settings.tvOmp')}</span>
          <span class="m-small m-accent">{t('settings.tvOmpNewer', { installed: installed, latest: v.latest || '' })}</span>
        </div>
        <button
          type="button"
          class={'m-btn m-btn-sm' + (latestUpdate.value ? ' m-btn-secondary' : ' m-btn-primary')}
          onClick={update}
        >
          {t('install.plan.updateOnTv')}
        </button>
      </div>
      {hint && (
        <div class="m-hint-warn" role="status">
          {t('install.assistant.noSelfUpdate')}
        </div>
      )}
    </>
  );
}

type AccountFetcher = () => Promise<BillingAccount | null>;
let accountFetcher: AccountFetcher | null = null;

/** Replaces the /v1/me call of the account row (tests); null restores the real one. */
export function setAccountFetcher(fn: AccountFetcher | null): void {
  accountFetcher = fn;
}

/** What the account row shows: signed in (with the paid-until date when known), signed out, or still checking. */
type AccountView = { kind: 'in'; until: number } | { kind: 'out' } | { kind: 'checking' };

/** A device token on this phone (legacy or the pair) or the last /v1/me answer; otherwise the server has to say. */
function localAccountView(): AccountView {
  const session = billingSession();
  if (session) return { kind: 'in', until: session.paidUntil };
  if (billingSignedOut()) return { kind: 'out' };
  const seen = seenAccount();
  if (seen) return { kind: 'in', until: seen.paidUntil };
  return { kind: 'checking' };
}

/**
 * «Подписка до …», «Вход выполнен» or «Войти», opening the account screen. A phone with the token pair keeps an
 * empty legacy `token`, and a phone linked by Telegram has no token at all, so the row asks /v1/me when there is no
 * session and shows «Проверяю вход…» (or the last known answer) instead of flashing «Войти».
 */
function AccountRow() {
  const [view, setView] = useState<AccountView>(localAccountView);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', tick);
    const id = window.setInterval(tick, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', tick);
      window.clearInterval(id);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    // only the latest check may paint: an older answer that arrives late (before «Отключить») is dropped
    let seq = 0;
    function check() {
      const local = localAccountView();
      setView(local);
      const mine = ++seq;
      if (billingSession()) return;
      const fetcher = accountFetcher ?? (() => fetchBillingAccount(phoneSourceContext()));
      fetcher().then(
        (account) => {
          if (!alive || mine !== seq || billingSession()) return;
          if (billingSignedOut()) {
            setView({ kind: 'out' });
            return;
          }
          setView(account ? { kind: 'in', until: account.paidUntil } : { kind: 'out' });
        },
        () => {
          // Server down: keep the last known answer, otherwise offer to sign in.
          if (alive && mine === seq && !billingSession()) setView(local.kind === 'in' ? local : { kind: 'out' });
        },
      );
    }
    check();
    const off = onBillingChange(() => {
      if (billingSession()) setView(localAccountView());
      else check();
    });
    return () => {
      alive = false;
      off();
    };
  }, []);
  const untilMs = view.kind === 'in' ? view.until : 0;
  const left = untilMs > now ? Math.ceil((untilMs - now) / 86400000) : 0;
  const until = untilMs ? billingDay(untilMs) : '';
  // «in» covers three different truths, and until now two of them read the same: a paid subscription with days
  // left, an expired one (it said just «Вход выполнен», which is not the news), and a linked account with no
  // paid period at all
  const expired = view.kind === 'in' && untilMs > 0 && untilMs <= now;
  const state =
    view.kind === 'checking' ? 'checking'
      : view.kind === 'out' ? 'out'
        : left > 0 ? 'active'
          : expired ? 'expired'
            : 'signedin';
  const tone = state === 'active' ? 'm-ok' : state === 'expired' ? 'm-error' : 'm-muted';
  const label =
    state === 'checking'
      ? t('settings.accountChecking')
      : state === 'out'
        ? t('common.signIn')
        : state === 'active'
          ? tp('sources.billing.daysLeft', left)
          : state === 'expired'
            ? t('sources.billing.expired')
            : until
              ? t('settings.subscribedUntil', { date: until })
              : t('settings.signedIn');
  return (
    <button
      type="button"
      class="m-set-row m-set-pick tm"
      data-code="P11.1"
      data-row="account"
      data-account={view.kind}
      data-account-state={state}
      aria-busy={view.kind === 'checking' ? 'true' : undefined}
      onClick={() => navigate({ name: 'account' })}
    >
      <span class={'m-account ' + tone}>
        {state === 'active' ? <span class="m-bill-dot" data-account-dot /> : null}
        {label}
      </span>
      <Icon d={CHEVRON} size={20} />
    </button>
  );
}

function useReachable(url: string): 'none' | 'checking' | 'ok' | 'down' {
  const [st, setSt] = useState<'checking' | 'ok' | 'down'>('checking');
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setSt('checking');
    const c = client.peek();
    const probe = c && c.baseUrl === url ? c : new TorrServerClient({ url });
    probe.echo().then(
      () => alive && setSt('ok'),
      () => alive && setSt('down'),
    );
    return () => {
      alive = false;
    };
  }, [url]);
  if (!url) return 'none';
  return st;
}

function reachText(st: 'none' | 'checking' | 'ok' | 'down'): string {
  if (st === 'ok') return t('settings.reachable');
  if (st === 'down') return t('settings.unreachable');
  if (st === 'checking') return t('settings.checking');
  return '';
}

/** «Сервер на телефоне» next to «Откуда смотреть»: its state, and its screen (start, download, update). */
function PhoneServerRow() {
  const st = localServer.value;
  if (!st.supported) return null;
  const state = st.running ? t('sources.flare.works') : !canRun(st) ? t('settings.localNotDownloaded') : t('settings.localStopped');
  return (
    <button type="button" class="m-set-row m-set-pick tm" data-code="P11.21" data-row="phone-server" onClick={() => navigate({ name: 'localServer' })}>
      <div class="m-set-text">
        <span>{t('settings.phoneServer')}</span>
        <span class="m-muted m-small">{state}</span>
      </div>
      <Icon d={CHEVRON} size={20} />
    </button>
  );
}

function syncWhen(at: number, now: number): string {
  const ago = syncAgo(at, now);
  if (ago.kind === 'never') return t('settings.syncNever');
  if (ago.kind === 'just') return t('settings.syncJust');
  if (ago.kind === 'min') return t('settings.syncAgoMin', { n: String(ago.n) });
  if (ago.kind === 'hour') return t('settings.syncAgoHour', { n: String(ago.n) });
  return t('settings.syncAgoDay', { n: String(ago.n) });
}

function syncReason(code: string): string {
  if (code === 'offline') return t('settings.syncOffline');
  if (code === 'denied') return t('settings.syncDenied');
  return t('settings.syncError');
}

function SyncRow() {
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<SyncDeviceRow[] | null>(null);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [v2, setV2] = useState(() => syncV2Status());
  void tick;
  const on = syncEnabled();
  const err = lastSyncError();
  const at = lastSyncAt();
  const blocked = allowed === false;
  useEffect(() => {
    const offStatus = onSyncV2Status(() => setV2(syncV2Status()));
    const id = window.setInterval(() => setNow(Date.now()), 30000);
    return () => {
      offStatus();
      window.clearInterval(id);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    function load() {
      fetchBillingAccount(phoneSourceContext()).then(
        (account) => {
          if (!alive) return;
          setAllowed(account && account.sync ? account.sync.allowed : null);
        },
        () => {
          if (alive) setAllowed(null);
        },
      );
    }
    load();
    const off = onBillingChange(load);
    function onShow() {
      if (document.visibilityState === 'visible') load();
    }
    document.addEventListener('visibilitychange', onShow);
    return () => {
      alive = false;
      off();
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  function go() {
    if (blocked) return;
    setBusy(true);
    runDeviceSync().then(() => {
      setBusy(false);
      setNow(Date.now());
      setTick((n) => n + 1);
    }, () => setBusy(false));
  }
  useEffect(() => {
    if (!blocked) go();
  }, [blocked]);
  function showDevices() {
    setOpen(true);
    // an unanswered request is not a failed one: without this the first open said «could not load» on a
    // working server, and on a slow network the lie stayed visible for the whole request
    setDevicesLoading(true);
    fetchSyncDevices().then(
      (rows) => { setDevicesLoading(false); setDevices(rows); },
      () => { setDevicesLoading(false); setDevices(null); },
    );
  }
  const status = blocked
    ? t('settings.syncNeedSub')
    : !on
      ? t('settings.syncLocal')
      : v2.lastError === 'offline' && v2.pending > 0
        ? t('settings.syncOfflineQueue', { n: v2.pending })
        : (v2.blocked > 0 || v2.lastError === 'error')
          ? t('settings.syncFail', { reason: syncReason('error') })
          : err
            ? t('settings.syncFail', { reason: syncReason(err) })
            : v2.pending > 0
              ? t('settings.syncPending', { n: v2.pending })
              : v2.transport && v2.lastAt
                ? t('settings.syncSynchronized')
                : t('settings.syncLast', { when: syncWhen(at, now) });
  return (
    <div class="m-set-nest" data-row="sync">
      <div class="m-set-row">
        <div class="m-set-text">
          <span>{t('settings.syncTitle')}</span>
          <span class={err && on && !blocked ? 'm-error' : 'm-muted m-small'}>{status}</span>
          <button type="button" class="m-link" onClick={showDevices}>{t('settings.syncAbout')}</button>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on && !blocked}
          aria-label={t('settings.syncTitle')}
          class={'m-switch' + (on && !blocked ? ' on' : '')}
          disabled={busy || blocked}
          onClick={() => {
            if (blocked) return;
            const next = !on;
            setSyncEnabled(next);
            setTick((n) => n + 1);
            if (next) go();
          }}
        >
          <span class="m-switch-knob" />
        </button>
      </div>
      {/* the action is a row of its own, not a card inside a card: see .m-set-nest in mobile.css */}
      {on && !blocked && (
        <>
          <button type="button" class="m-btn m-btn-secondary" disabled={busy} onClick={go}>{t('settings.syncNow')}</button>
          {err ? <button type="button" class="m-btn m-btn-secondary" disabled={busy} onClick={go}>{t('settings.syncRetry')}</button> : null}
        </>
      )}
      {on && !blocked ? <PresenceCards /> : null}
      {open && (
        <div class="m-set-row">
          <div class="m-set-text">
            <span>{t('settings.syncDevicesTitle')}</span>
            {/* while the request runs nothing is claimed; an error appears only after a finished failure, and an
                empty answer stays «no other devices» */}
            {!devicesLoading && devices === null ? <span class="m-muted m-small" data-devices-failed>{t('discover.pageFailed')}</span> : null}
            {!devicesLoading && devices && devices.length === 0 ? <span class="m-muted m-small">{t('settings.syncNoDevices')}</span> : null}
            {devices ? devices.map((d) => (
              <span class="m-muted m-small" key={d.id}>{d.self ? t('settings.syncThis') : (d.name || d.id.slice(0, 8))}</span>
            )) : null}
          </div>
        </div>
      )}
    </div>
  );
}

export function Settings() {
  const [query, setQuery] = useState('');
  const server = activeServer.value;
  const tv = activeTv.value;
  const monitor = loadMonitorSettings();
  const omp = useTvOmp();
  const reach = useReachable(server ? server.url : '');
  const connected = tvState.value === 'connected';
  const ompMissing = omp.ready && !!omp.v && !omp.v.installed;
  const showWizard = !tv || (connected && ompMissing);

  async function check() {
    const r = await phoneFeedUrl().then((url) => runUpdateCheck({ manual: true, url })).catch((): CheckResult => 'error');
    if (r === 'error') showToast(t('updateScreen.checkFailed'));
    else if (r === 'latest' && manualLatestHint(APP_VERSION, settings.value.betaUpdates) === 'betaOff') showToast(t('updateScreen.betaOffHint'));
    else if (r === 'latest') showToast(t('updateScreen.latest'));
  }

  const where = server ? chosenName(server) || t('tvSettings.server') : t('settings.notChosen');
  const wifi = loadWifiPrefs();
  void wifiPrefsVersion.value;
  const mode = wifi.enabled && !wifi.overrideId ? t('settings.watchFromModeAuto') : t('settings.watchFromModeAlways');
  const whereLine = (server ? where + ' · ' + reachText(reach) : where) + ' · ' + mode;
  const tvPlatform = tv ? (tv.kind === 'atv' ? 'Android TV' : 'webOS') : '';
  const tvLine = tv ? shortDeviceName(tv.name) + ' · ' + tvPlatform : t('settings.notChosen');
  const rowOn = (text: string) => settingsHit(query, text);
  const rows = {
    // the row shows one of the plural forms of «days left» depending on the number, and the search matches
    // substrings, not stems: index the forms the row can actually print (1 / 2 / 5 cover Russian's three)
    account: rowOn([
      t('settings.account'), t('common.signIn'), t('settings.signedIn'), t('settings.accountChecking'),
      t('settings.subscribedUntil', { date: '' }), t('sources.billing.expired'),
      tp('sources.billing.daysLeft', 1), tp('sources.billing.daysLeft', 2), tp('sources.billing.daysLeft', 5),
    ].join(' ')),
    sync: rowOn([t('settings.syncTitle'), t('settings.syncLast', { when: '' }), t('settings.syncLocal'), t('settings.syncNever')].join(' ')),
    invite: rowOn(t('invite.title')),
    tv: rowOn([t('history.tv'), tvLine].join(' ')),
    tvSearch: rowOn([t('settings.tvSearch'), t('settings.tvSearchHint'), t('settings.tvSearchOff'), t('settings.tvSearchStore'), t('settings.tvSearchStoreHint')].join(' ')),
    // a row whose screen this build closes must not be offered (and must not swallow the «nothing found» message)
    install: !storeHiddenRoute('install') && rowOn(t('install.assistant.title')),
    watchFrom: rowOn([t('settings.watchFrom'), whereLine].join(' ')),
    phone: !storeHiddenRoute('localServer') && rowOn([t('settings.phoneServer'), t('sources.flare.works'), t('settings.localNotDownloaded'), t('settings.localStopped')].join(' ')),
    player: rowOn([t('player.videoPlayer'), t('player.askShort'), t('player.embeddedPlayerPhone'), t('player.p2160AppPhone'), t('player.builtinPlayerPhone')].join(' ')),
    language: rowOn([t('settings.language.title'), languageName('system'), languageName('ru'), languageName('en')].join(' ')),
    history: rowOn([t('settings.sharedHistory'), t('settings.sharedHistoryOn'), t('settings.sharedHistoryOff')].join(' ')),
    prebuffer: rowOn([t('settings.prebufferMetered'), t('settings.prebufferMeteredHint')].join(' ')),
    audiobooks: rowOn(t('audiobooks.title')),
    sources: !storeHiddenRoute('sources') && rowOn(t('settings.whereSearch')),
    seeds: rowOn([t('settings.liveSeeds'), t('settings.liveSeedsHint')].join(' ')),
    rank: rowOn([t('settings.helpRank'), t('settings.helpRankHint')].join(' ')),
    monitor: !storeHiddenRoute('monitor') && rowOn([t('settings.followNew'), t('sources.state.off')].join(' ')),
    testMode: rowOn([t('settings.testModeTitle'), t('settings.testModeHint')].join(' ')),
    testSize: rowOn(t('settings.testLabelSize')),
    version: rowOn([t('settings.version'), APP_VERSION, t('whatsNew.title'), betaBadge()].join(' ')),
    check: rowOn([t('updateScreen.check'), t('updateScreen.latest')].join(' ')),
    report: rowOn([t('settings.reportTitle'), t('settings.reportSend')].join(' ')),
    help: rowOn(t('settings.help')),
    storage: rowOn([t('settings.storageTitle'), t('settings.storageEmpty'), t('settings.storageClear')].join(' ')),
    friends: rowOn(t('settings.tellFriends')),
    onboarding: rowOn(t('settings.showOnboarding')),
    hints: rowOn([t('settings.resetHints'), t('settings.hintsAgain')].join(' ')),
    support: rowOn(t('settings.support')),
    advanced: rowOn(t('settings.advanced')),
    // the legal row is always rendered (a store rule), but its title still has to count as a search hit, or the
    // screen claims «ничего не найдено» above the row that matches the words
    privacy: rowOn(t('settings.privacy')),
  };
  const any = Object.keys(rows).some((k) => rows[k as keyof typeof rows]);

  return (
    <div class="m-screen" data-route="settings">
      <ScreenHeader title={t('common.settings')} />
      <FaqDone mark="updates" />
      <label class="m-faq-search">
        <input
          class="m-input"
          type="search"
          data-settings-search=""
          aria-label={t('settings.find')}
          placeholder={t('settings.find')}
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
      </label>
      {query.trim() && !any && (
        <p class="m-muted" data-settings-empty>
          {t('settings.findEmpty')}
        </p>
      )}

      {(rows.account || rows.invite || rows.sync) && (
      <section class="m-set-group" data-section="account">
        <div class="m-set-label">{t('settings.account')}</div>
        {rows.account && <AccountRow />}
        {rows.sync && <SyncRow />}
        {rows.invite && (
          <button type="button" class="m-set-row m-set-pick" data-row="invite" onClick={() => navigate({ name: 'invite' })}>
            <span>{t('invite.title')}</span>
            <Icon d={CHEVRON} size={20} />
          </button>
        )}
      </section>
      )}

      {(rows.tv || rows.tvSearch || rows.install) && (
      <section class="m-set-group" data-section="tv">
        <div class="m-set-label">{t('history.tv')}</div>
        {rows.tv && <button type="button" class="m-set-row m-set-pick tm" data-code="P11.2" data-row="tv" onClick={() => navigate({ name: 'tv' })}>
          <i class="m-set-ico" aria-hidden="true">
            <Icon d="M3 5h18v11H3zM8 20h8" size={18} />
          </i>
          <span>
            {tv && connected ? <span class="m-bill-dot" data-tv-dot /> : null}
            {tvLine}
          </span>
          <Icon d={CHEVRON} size={20} />
        </button>}
        {rows.tv && !tv && <FoundTvs />}
        {rows.tv && <TvOmpRow v={omp.v} />}
        {rows.tvSearch && <TvSearchRow />}
        {showWizard && rows.install && (
          <button type="button" class="m-set-row m-set-pick tm" data-code="P11.3" data-row="install" onClick={() => navigate({ name: 'install' })}>
            <span>{t('install.assistant.title')}</span>
            <Icon d={CHEVRON} size={20} />
          </button>
        )}
      </section>
      )}

      {(rows.watchFrom || rows.phone || rows.player || rows.language || rows.history || rows.prebuffer) && (
      <section class="m-set-group" data-section="watch">
        <div class="m-set-label">{t('settings.watch')}</div>
        {rows.watchFrom && <button type="button" class="m-set-row m-set-pick tm" data-code="P11.5" data-row="watch-from" onClick={() => navigate({ name: 'watchFrom' })}>
          <div class="m-set-text">
            <span>{t('settings.watchFrom')}</span>
            <span class="m-muted m-small">{whereLine}</span>
          </div>
          <Icon d={CHEVRON} size={20} />
        </button>}
        {rows.phone && <PhoneServerRow />}
        {rows.player && <VideoPlayerRow />}
        {rows.language && <LanguageRow />}
        {rows.history && <div class="m-set-row" data-row="shared-history">
          <div class="m-set-text">
            <span>{t('settings.sharedHistory')}</span>
            <span class="m-muted m-small">{settings.value.sharedHistory ? t('settings.sharedHistoryOn') : t('settings.sharedHistoryOff')}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.value.sharedHistory}
            aria-label={t('settings.sharedHistory')}
            class={'m-switch' + (settings.value.sharedHistory ? ' on' : '')}
            onClick={() => updateSettings({ sharedHistory: !settings.value.sharedHistory })}
          >
            <span class="m-switch-knob" />
          </button>
        </div>}
        {rows.prebuffer && <div class="m-set-row" data-row="prebuffer">
          <div class="m-set-text">
            <span>{t('settings.prebufferMetered')}</span>
            <span class="m-muted m-small">{t('settings.prebufferMeteredHint')}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.value.prebufferOnMetered}
            aria-label={t('settings.prebufferMetered')}
            class={'m-switch' + (settings.value.prebufferOnMetered ? ' on' : '')}
            onClick={() => updateSettings({ prebufferOnMetered: !settings.value.prebufferOnMetered })}
          >
            <span class="m-switch-knob" />
          </button>
        </div>}
      </section>
      )}

      {(rows.audiobooks || rows.sources || rows.seeds || rows.rank || rows.monitor) && (
      <section class="m-set-group" data-section="search">
        <div class="m-set-label">{t('settings.search')}</div>
        {rows.audiobooks && <button type="button" class="m-set-row m-set-pick tm" data-code="P11.8" data-row="audiobooks" onClick={() => navigate({ name: 'audiobooks' })}>
          <span>{t('audiobooks.title')}</span>
          <Icon d={CHEVRON} size={20} />
        </button>}
        {rows.sources && <button type="button" class="m-set-row m-set-pick tm" data-code="P11.9" onClick={() => navigate({ name: 'sources' })}>
          <span>{t('settings.whereSearch')}</span>
          <Icon d={CHEVRON} size={20} />
        </button>}
        {rows.seeds && <div class="m-set-row tm" data-code="P11.10" data-row="live-seeds">
          <div class="m-set-text">
            <span>{t('settings.liveSeeds')}</span>
            <span class="m-muted m-small">{t('settings.liveSeedsHint')}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.value.liveSeeds}
            aria-label={t('settings.liveSeeds')}
            class={'m-switch' + (settings.value.liveSeeds ? ' on' : '')}
            onClick={() => updateSettings({ liveSeeds: !settings.value.liveSeeds })}
          >
            <span class="m-switch-knob" />
          </button>
        </div>}
        {rows.rank && <div class="m-set-row tm" data-row="help-rank">
          <div class="m-set-text">
            <span>{t('settings.helpRank')}</span>
            <span class="m-muted m-small">{t('settings.helpRankHint')}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.value.helpRank !== false}
            aria-label={t('settings.helpRank')}
            class={'m-switch' + (settings.value.helpRank !== false ? ' on' : '')}
            onClick={() => updateSettings({ helpRank: settings.value.helpRank === false })}
          >
            <span class="m-switch-knob" />
          </button>
        </div>}
        {rows.monitor && <button type="button" class="m-set-row m-set-pick tm" data-code="P11.11" onClick={() => navigate({ name: 'monitor' })}>
          <span>{t('settings.followNew')}</span>
          <span class="m-muted">{monitor.enabled ? hoursText(monitor.hours) : t('sources.state.off')}</span>
          <Icon d={CHEVRON} size={20} />
        </button>}
      </section>
      )}

      {(rows.testMode || rows.testSize || rows.version || rows.check || rows.report || rows.help || rows.storage || rows.friends || rows.onboarding || rows.hints || rows.support) && (
      <section class="m-set-group" data-section="app">
        <div class="m-set-label">{t('settings.app')}</div>
        {isBetaBuild() && rows.testMode && (
          <div class="m-set-row tm" data-code="P11.19">
            <div class="m-set-text">
              <span>{t('settings.testModeTitle')}</span>
              <span class="m-muted m-small">{t('settings.testModeHint')}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.value.testMode}
              aria-label={t('settings.testModeTitle')}
              class={'m-switch tm' + (settings.value.testMode ? ' on' : '')}
              data-code={settings.value.testMode ? 'P11.19.1' : 'P11.19.2'}
              onClick={() => updateSettings({ testMode: !settings.value.testMode })}
            >
              <span class="m-switch-knob" />
            </button>
          </div>
        )}
        {/* the size of labels that are not shown is not a setting: the slider comes with the switch on */}
        {isBetaBuild() && settings.value.testMode && rows.testSize && (
          <div class="m-set-row m-test-size tm" data-code="P11.20">
            <span>{t('settings.testLabelSize')}</span>
            <span class="m-muted m-test-size-value">{testLabelPhone()} px</span>
            <input
              type="range"
              class="m-test-size-range"
              min={PHONE_LABEL_PX.min}
              max={PHONE_LABEL_PX.max}
              step={PHONE_LABEL_PX.step}
              value={testLabelPhone()}
              aria-label={t('settings.testLabelSize')}
              onInput={(e) => updateSettings({ testLabelPhonePx: clampLabelPx(Number((e.currentTarget as HTMLInputElement).value), PHONE_LABEL_PX) })}
            />
          </div>
        )}
        {rows.version && <button type="button" class="m-set-row m-set-pick tm" data-code="P11.12" onClick={() => openWhatsNew(phoneChangelog(), APP_VERSION)}>
          <span class="m-set-name">{t('settings.version')}</span>
          <span class="m-muted m-set-version">
            {APP_VERSION}
            {isBetaVersion(APP_VERSION) && <span class="m-badge-beta">{betaBadge()}</span>} · {t('whatsNew.title')}
          </span>
          <Icon d={CHEVRON} size={20} />
        </button>}
        {rows.check && (latestUpdate.value ? (
          <button type="button" class="m-set-row m-set-pick tm" data-code="P11.13" data-row="update-available" onClick={() => (updatePrompt.value = latestUpdate.value)}>
            <span>{updateTitle(latestUpdate.value.version, APP_VERSION)}</span>
            <Icon d={CHEVRON} size={20} />
          </button>
        ) : (
          <button type="button" class="m-set-row m-set-pick tm" data-code="P11.13" data-row="check-update" onClick={() => void check()}>
            <span>{t('updateScreen.check')}</span>
            <Icon d={CHEVRON} size={20} />
          </button>
        ))}
        {rows.report && <ReportRow />}
        {rows.help && <button type="button" class="m-set-row m-set-pick tm" data-code="P11.14" onClick={() => navigate({ name: 'faq' })}>
          <span>{t('settings.help')}</span>
          <Icon d={CHEVRON} size={20} />
        </button>}
        {rows.storage && <PosterStorageRow />}
        {rows.friends && <button type="button" class="m-set-row m-set-pick tm" data-code="P11.22" data-row="tell-friends" onClick={() => void sendShare(friendsShare())}>
          <span>{t('settings.tellFriends')}</span>
          <Icon d={CHEVRON} size={20} />
        </button>}
        {rows.onboarding && <button type="button" class="m-set-row m-set-pick tm" data-code="P11.15" data-row="onboarding" onClick={() => openOnboarding()}>
          <span>{t('settings.showOnboarding')}</span>
          <Icon d={CHEVRON} size={20} />
        </button>}
        {rows.hints && <button
          type="button"
          class="m-set-row m-set-pick tm"
          data-code="P11.16"
          data-row="reset-hints"
          onClick={() => {
            resetHints();
            showToast(t('settings.hintsAgain'));
          }}
        >
          <span>{t('settings.resetHints')}</span>
          <Icon d={CHEVRON} size={20} />
        </button>}
        {rows.support && activeMethods().length > 0 && (
          <button type="button" class="m-set-row m-set-pick tm" data-code="P11.17" onClick={openDonate}>
            <span>{t('settings.support')}</span>
            <Icon d={CHEVRON} size={20} />
          </button>
        )}
      </section>
      )}

      {/* п. 5.1 правил магазина: политика обязана быть доступна внутри приложения, а не только в карточке.
          Своя секция и без условия rows.* - поиск по настройкам не должен прятать правовую ссылку */}
      <section class="m-set-group" data-section="legal">
        <button type="button" class="m-set-row m-set-pick tm" data-code="P11.23" data-row="privacy" onClick={() => window.open(privacyUrl(), '_system')}>
          <span>{t('settings.privacy')}</span>
          <Icon d={CHEVRON} size={20} />
        </button>
      </section>

      {rows.advanced && (
      <section class="m-set-group" data-section="advanced">
        <button type="button" class="m-set-row m-set-pick tm" data-code="P11.18" data-row="advanced" onClick={() => navigate({ name: 'advanced' })}>
          <span>{t('settings.advanced')}</span>
          <Icon d={CHEVRON} size={20} />
        </button>
      </section>
      )}
    </div>
  );
}
