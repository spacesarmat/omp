import { useEffect, useState } from 'preact/hooks';
import { settings, updateSettings, resetSettings } from '../store/settings';
import { client, activeServer, serverHost } from '../store/servers';
import type { ServerSettings } from '../api/types';
import { errorMessage } from '../api/http';
import { LANG_OPTIONS } from '../lib/tracks';
import { APP_VERSION } from '../version';
import { subSizeOptions } from '../player/subtitleOffset';
import { goBack, navigate } from '../ui/nav';
import { askText } from '../ui/TextDialog';
import type { TmdbConfig } from '../api/types';
import { FocusGroup, ChoiceRow, onOff, Button, Focusable, StepperRow } from '../ui/components';
import { playerEngineOptions, vlcUnavailable, vlcAvailable } from '../player/nativeEngine';
import { nativeOpenOnStartupState, nativePlugin, nativeRequestOpenOnStartupOverlay, nativeSetOpenOnStartup } from '../platform/androidNative';
import { p2160Package, P2160_RELEASES_URL } from '../player/player2160';
import { Qr } from '../ui/Qr';
import { tvGlyphs } from '../ui/tvText';
import { restoreFocus, rowArrow } from '../ui/focus';
import { confirmDialog } from '../ui/dialog';
import { toast } from '../ui/toast';
import { latestUpdate, checkForUpdate } from '../store/updates';
import { openHbChannel } from '../platform/hbchannel';
import { extendDevMode } from '../platform/devmode';
import { HB_REPO_URL, updateTitle } from '../lib/updateInfo';
import { platformKind } from '../platform/env';
import { STORE_BUILD } from '../storeMode';
import { logEntries, clearLog, logVersion, logTime, levelLabel, areaLabel, lastSeen, repeatSuffix, recentEntries } from '../lib/log';
import { clearCrashReports } from '../report/crash';
import { cacheOptions, preloadOptions, readaheadOptions, connsOptions, rateOptions, disconnectOptions, withCurrent } from '../lib/serverSettingsOptions';
import { t, LANGS, type LanguageSetting } from '../i18n';
import { openOnboarding } from '../onboarding/gate';
import { LANGUAGE_NAMES } from '../i18n/languageNames';
import { clampLabelPx, isBetaBuild, TV_LABEL_PX } from '../testmode/active';

const seekOptions = () => [5, 10, 15, 30, 60].map((v) => ({ value: v, label: v + ' ' + t('common.sec') }));
const subColorOptions = (): { value: 'white' | 'yellow'; label: string }[] => [
  { value: 'white', label: t('tvSettings.white') },
  { value: 'yellow', label: t('tvSettings.yellow') },
];

const LOG_BRIEF = 20;

/** «Язык»: a press cycles Как в системе → the 13 supported languages (read at render: the labels follow the language). */
function languageOptions(): { value: LanguageSetting; label: string }[] {
  return [
    { value: 'system', label: t('settings.language.system') },
    ...LANGS.map((l) => ({ value: l, label: LANGUAGE_NAMES[l] })),
  ];
}

/** Android TV: «Плеер» — the engine of the native player (per torrent: the player menu). */
function PlayerEngineSection() {
  const cur = settings.value.playerEngine;
  const [vlcOk, setVlcOk] = useState(true);
  useEffect(() => {
    let live = true;
    vlcAvailable(nativePlugin()).then((ok) => { if (live) setVlcOk(ok); });
    return () => { live = false; };
  }, []);
  return (
    <div class="engine-block">
      <h2>{t('tvSettings.player')}</h2>
      <div class="muted engine-intro">{t('tvSettings.engineIntro')}</div>
      {playerEngineOptions().map((o) => {
        const off = o.value === 'vlc' && !vlcOk;
        return (
          <Focusable
            key={o.value}
            focusKey={'set-engine-' + o.value}
            className={'engine-option' + (cur === o.value ? ' on' : '')}
            role="radio"
            ariaChecked={cur === o.value}
            ariaLabel={o.name}
            disabled={off}
            onPress={() => updateSettings({ playerEngine: o.value })}
          >
            <span class="engine-dot" />
            <span class="engine-texts">
              <span class="engine-name">{o.name}</span>
              <span class="engine-text">{off ? vlcUnavailable() : o.text}</span>
            </span>
          </Focusable>
        );
      })}
      <ChoiceRow
        focusKey="set-always-ffmpeg"
        label={t('tvSettings.alwaysFfmpeg')}
        value={settings.value.alwaysFfmpeg}
        options={onOff()}
        onChange={(v) => updateSettings({ alwaysFfmpeg: v })}
      />
      <div class="muted engine-note">{t('tvSettings.alwaysFfmpegHint')}</div>
      <div class="muted engine-note">{t('tvSettings.engineNote')}</div>
    </div>
  );
}

/** Android TV: «Плеер для видео» — the built-in player or 2160 Player (offered only when installed; else a QR to get it). */
function VideoPlayerSection() {
  const cur = settings.value.videoPlayer;
  const [pkg, setPkg] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    p2160Package(nativePlugin()).then((p) => { if (live) setPkg(p); });
    return () => { live = false; };
  }, []);
  const missing = pkg === null;
  return (
    <div class="engine-block">
      <ChoiceRow
        focusKey="set-videoPlayer"
        label={t('player.videoPlayer')}
        value={cur}
        options={[
          { value: 'builtin' as const, label: t('player.builtinPlayer') },
          { value: 'p2160' as const, label: t('player.p2160') },
        ]}
        onChange={(v) => { if (v === 'builtin' || !missing) updateSettings({ videoPlayer: v }); }}
      />
      {missing && <div class="muted engine-note">{tvGlyphs(t('player.p2160') + ' - ' + t('player.p2160Missing'))}</div>}
      {missing && <div class="row"><Qr text={P2160_RELEASES_URL} size={160} /></div>}
      <div class="muted engine-note">{tvGlyphs(t('player.p2160Note'))}</div>
    </div>
  );
}

/** The last entries of the error log, newest first (read-only; the full log with sharing is on the phone). */
function LogBrief() {
  void logVersion.value; // re-render on new entries
  const list = recentEntries(logEntries(), LOG_BRIEF);
  return (
    <div class="log-brief">
      {list.length === 0 ? (
        <div class="log-empty">{t('tvSettings.logEmpty')}</div>
      ) : (
        list.map((e, i) => (
          <div class={'log-line log-' + e.l} key={e.t + ':' + i}>
            <span class="log-level">{levelLabel(e.l)}</span> {logTime(lastSeen(e))} · {areaLabel(e.a)}: {e.x}{repeatSuffix(e)}
          </div>
        ))
      )}
      <div class="row">
        <Button
          focusKey="set-log-clear"
          label={t('tvSettings.clearLog')}
          onPress={() => confirmDialog(t('tvSettings.clearLogAsk'), t('tvSettings.clear'), 'clear-log').then((ok) => { if (ok) { clearLog(); clearCrashReports(); } })}
        />
      </div>
    </div>
  );
}

/** Android TV only: «Открывать при включении». webOS and the phone UI never render this. */
function OpenOnStartupSection() {
  const on = settings.value.openOnStartup;
  const [blocked, setBlocked] = useState(false);
  const applyBlocked = (s: { launchBlocked?: boolean; canDrawOverlays?: boolean } | null) => {
    setBlocked(!!s && s.launchBlocked === true && s.canDrawOverlays !== true);
  };
  useEffect(() => {
    let live = true;
    const refresh = () => {
      nativeOpenOnStartupState().then((s) => { if (live) applyBlocked(s); }, () => undefined);
    };
    refresh();
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', refresh);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const change = (v: boolean) => {
    updateSettings({ openOnStartup: v });
    nativeSetOpenOnStartup(v).then((s) => {
      applyBlocked(s);
      if (!v || !s || s.needsOverlay !== true) return;
      confirmDialog(t('tvSettings.openOnStartupOverlayAsk'), t('tvSettings.openOnStartupAllow'), 'startup-overlay').then((ok) => {
        if (!ok) return;
        nativeRequestOpenOnStartupOverlay().then((opened) => {
          if (opened === false) toast(t('tvSettings.openOnStartupNoScreen'), 'error');
        }, () => undefined);
      });
    }, () => undefined);
  };
  return (
    <div>
      <ChoiceRow
        focusKey="set-open-on-startup"
        label={t('tvSettings.openOnStartup')}
        value={on}
        options={onOff()}
        onChange={change}
      />
      <div class="muted engine-note">{t('tvSettings.openOnStartupHint')}</div>
      {on && blocked && (
        <div class="row" style={{ marginTop: '16px' }}>
          <div class="grow muted">{t('tvSettings.openOnStartupBlocked')}</div>
          <Button focusKey="set-open-on-startup-allow" label={t('tvSettings.openOnStartupAllow')} onPress={() => {
            nativeRequestOpenOnStartupOverlay().then((opened) => {
              if (opened === false) toast(t('tvSettings.openOnStartupNoScreen'), 'error');
            }, () => undefined);
          }} />
        </div>
      )}
    </div>
  );
}

/** A name a person chose. Empty when the server is still named after its address. */
function chosenServerName(s: { name: string; url: string }): string {
  const host = serverHost(s.url);
  const name = (s.name || '').trim();
  if (!name || serverHost(name).toLowerCase() === host.toLowerCase()) return '';
  return name;
}

export function SettingsScreen() {
  const s = settings.value;
  const server = activeServer.value;
  const c = client.value;
  const [reach, setReach] = useState<'checking' | 'ok' | 'down'>('checking');

  useEffect(() => {
    restoreFocus('SETTINGS');
  }, []);

  useEffect(() => {
    if (!c) return;
    let live = true;
    setReach('checking');
    c.echo().then(
      () => { if (live) setReach('ok'); },
      () => { if (live) setReach('down'); },
    );
    return () => { live = false; };
  }, [server ? server.url : '']);

  const where = !server
    ? t('errors.noServerSelected')
    : (chosenServerName(server) || t('tvSettings.server')) + ' · ' + (reach === 'ok' ? t('settings.reachable') : reach === 'down' ? t('settings.unreachable') : t('settings.checking'));

  // Button rows sit on the right of a full-width choice. Geometry skips the short ones; these neighbours do not.
  const tail = [
    ['set-subBackground'],
    ['set-server', 'set-pair'],
    ...(STORE_BUILD ? [] : [['set-sources'], ['set-live-seeds']]),
    ...(STORE_BUILD ? [] : [['set-update-check']]),
    STORE_BUILD
      ? ['set-faq', 'set-advanced']
      : ['set-update'].concat(platformKind() === 'androidtv' ? [] : ['set-addHbRepo']).concat(['set-faq', 'set-advanced']),
    platformKind() === 'androidtv' || STORE_BUILD ? ['set-onboarding'] : ['set-devmode-extend', 'set-onboarding'],
  ];
  if (isBetaBuild()) tail.push(['set-test-mode'], ['set-test-size']);
  const nav = (key: string) => rowArrow(tail, key);

  return (
    <FocusGroup focusKey="SETTINGS" className="screen settings">
      <h1>{t('common.settings')}</h1>

      <h2>{t('settings.watch')}</h2>
      <ChoiceRow
        focusKey="set-language"
        label={t('settings.language.title')}
        value={s.language}
        options={languageOptions()}
        onChange={(v) => updateSettings({ language: v })}
      />
      {platformKind() === 'androidtv' && <PlayerEngineSection />}
      {platformKind() === 'androidtv' && <VideoPlayerSection />}
      <ChoiceRow focusKey="set-audio" label={t('tvSettings.audioLang')} value={s.audioLang} options={LANG_OPTIONS} onChange={(v) => updateSettings({ audioLang: v })} />
      <ChoiceRow focusKey="set-subtitlesOn" label={t('tvSettings.subtitlesOn')} value={s.subtitlesOn} options={onOff()} onChange={(v) => updateSettings({ subtitlesOn: v })} />
      <ChoiceRow focusKey="set-subLang" label={t('tvSettings.subLang')} value={s.subLang} options={LANG_OPTIONS} onChange={(v) => updateSettings({ subLang: v })} />
      <ChoiceRow focusKey="set-seekStep" label={t('tvSettings.seekStep')} value={s.seekStep} options={seekOptions()} onChange={(v) => updateSettings({ seekStep: v })} />
      <ChoiceRow focusKey="set-edgeStep" label={t('tvSettings.edgeStep')} value={s.edgeSeekStep} options={[5, 10, 15].map((v) => ({ value: v, label: v + ' ' + t('common.sec') }))} onChange={(v) => updateSettings({ edgeSeekStep: v })} />
      <ChoiceRow focusKey="set-autoNext" label={t('tvSettings.autoNext')} value={s.autoNext} options={onOff()} onChange={(v) => updateSettings({ autoNext: v })} />
      <ChoiceRow focusKey="set-prebuffer" label={t('settings.prebufferMetered')} value={s.prebufferOnMetered} options={onOff()} onChange={(v) => updateSettings({ prebufferOnMetered: v })} />
      {s.videoPlayer !== 'p2160' && (
        <ChoiceRow focusKey="set-fallback" label={t('settings.fallbackAuto')} value={s.fallbackAuto} options={onOff()} onChange={(v) => updateSettings({ fallbackAuto: v })} />
      )}
      <ChoiceRow focusKey="set-showStats" label={t('tvSettings.showStats')} value={s.showStats} options={onOff()} onChange={(v) => updateSettings({ showStats: v })} />

      <h2>{t('common.subtitles')}</h2>
      <ChoiceRow focusKey="set-subSize" label={t('tvSettings.subSize')} value={s.subSize} options={subSizeOptions()} onChange={(v) => updateSettings({ subSize: v })} />
      <ChoiceRow focusKey="set-subColor" label={t('tvSettings.subColor')} value={s.subColor} options={subColorOptions()} onChange={(v) => updateSettings({ subColor: v })} />
      <ChoiceRow focusKey="set-subBackground" label={t('tvSettings.subBackground')} value={s.subBackground} options={onOff()} onChange={(v) => updateSettings({ subBackground: v })} onArrow={nav('set-subBackground')} />

      <h2>{t('settings.watchFrom')}</h2>
      <div class="row">
        <div class="grow">{where}</div>
        <Button focusKey="set-server" label={t('catalog.changeServer')} onPress={() => navigate({ name: 'connect' })} onArrow={nav('set-server')} />
        <Button focusKey="set-pair" label={t('pair.title')} onPress={() => navigate({ name: 'pairPhone' })} onArrow={nav('set-pair')} />
      </div>

      {!STORE_BUILD && (
        <>
          <h2>{t('settings.search')}</h2>
          <div class="row">
            <div class="grow muted">{platformKind() === 'androidtv' ? t('tvSettings.sourcesNote') : t('phoneSources.settingsNote')}</div>
            <Button focusKey="set-sources" label={t('settings.whereSearch')} onPress={() => navigate({ name: 'sources' })} onArrow={nav('set-sources')} />
          </div>
          <ChoiceRow focusKey="set-live-seeds" label={t('settings.liveSeeds')} value={s.liveSeeds} options={onOff()} onChange={(v) => updateSettings({ liveSeeds: v })} onArrow={nav('set-live-seeds')} />
          <div class="muted">{t('settings.liveSeedsHint')}</div>
          <ChoiceRow focusKey="set-help-rank" label={t('settings.helpRank')} value={s.helpRank !== false} options={onOff()} onChange={(v) => updateSettings({ helpRank: v })} onArrow={nav('set-help-rank')} />
          <div class="muted">{t('settings.helpRankHint')}</div>
        </>
      )}

      <h2>{t('settings.app')}</h2>
      {platformKind() === 'androidtv' && <OpenOnStartupSection />}
      {platformKind() === 'androidtv' && (
        <>
          <ChoiceRow
            focusKey="set-hdmi-cec"
            label={t('tvSettings.hdmiCec')}
            value={s.hdmiCec}
            options={onOff()}
            onChange={(v) => updateSettings({ hdmiCec: v })}
          />
          <div class="muted">{t('tvSettings.hdmiCecHint')}</div>
        </>
      )}
      <div class="row">
        <div class="grow">
          {t('tvSettings.aboutLine', { version: APP_VERSION })}
          {latestUpdate.value ? t('tvSettings.availableVersion', { version: latestUpdate.value.version }) : ''}
        </div>
        {!STORE_BUILD && (
          <Button
            focusKey="set-update-check"
            label={t('updateScreen.check')}
            onArrow={nav('set-update-check')}
            onPress={() => checkForUpdate({ manual: true }).then((r) => {
              if (r === 'error') toast(t('updateScreen.checkFailed'), 'error');
              else if (r === 'latest') toast(t('updateScreen.latest'));
            })}
          />
        )}
      </div>
      <div class="row" style={{ marginTop: '16px' }}>
        {!STORE_BUILD && <Button focusKey="set-update" label={latestUpdate.value ? updateTitle(latestUpdate.value.version, APP_VERSION) : t('tvSettings.update')} onPress={() => navigate({ name: 'update' })} onArrow={nav('set-update')} />}
        {!STORE_BUILD && platformKind() !== 'androidtv' && (
          <Button
            focusKey="set-addHbRepo"
            label={t('tvSettings.addHbRepo')}
            onArrow={nav('set-addHbRepo')}
            onPress={() => { openHbChannel(HB_REPO_URL).catch(() => toast(t('updateScreen.openHbFailed'), 'error')); }}
          />
        )}
        <Button focusKey="set-faq" label={t('settings.help')} onPress={() => navigate({ name: 'faq' })} onArrow={nav('set-faq')} />
        <Button focusKey="set-advanced" label={t('settings.advanced')} onPress={() => navigate({ name: 'advanced' })} onArrow={nav('set-advanced')} />
      </div>
      <div class="row">
        {!STORE_BUILD && platformKind() !== 'androidtv' && (
          <Button
            focusKey="set-devmode-extend"
            label={t('tvSettings.devmodeExtend')}
            onArrow={nav('set-devmode-extend')}
            onPress={() => {
              extendDevMode(Date.now()).then(
                () => toast(t('tvSettings.devmodeOpened')),
                () => toast(t('tvSettings.devmodeOpenFailed'), 'error'),
              );
            }}
          />
        )}
        <Button focusKey="set-onboarding" label={t('settings.showOnboarding')} onPress={() => openOnboarding()} onArrow={nav('set-onboarding')} />
      </div>
      {isBetaBuild() && (
        <div>
          <ChoiceRow
            focusKey="set-test-mode"
            label={t('settings.testModeTitle')}
            value={s.testMode}
            options={onOff()}
            onChange={(v) => updateSettings({ testMode: v })}
            onArrow={nav('set-test-mode')}
          />
          <StepperRow
            focusKey="set-test-size"
            label={t('settings.testLabelSize')}
            value={clampLabelPx(s.testLabelPx, TV_LABEL_PX)}
            min={TV_LABEL_PX.min}
            max={TV_LABEL_PX.max}
            step={TV_LABEL_PX.step}
            unit="px"
            onChange={(v) => updateSettings({ testLabelPx: v })}
            onArrow={nav('set-test-size')}
          />
          <div class="muted">{t('settings.testModeHint')}</div>
        </div>
      )}
    </FocusGroup>
  );
}

/** Server options, update checks, the log and a reset. Everyday settings stay on the main screen. */
export function AdvancedSettingsScreen() {
  const c = client.value;
  const s = settings.value;
  const [srv, setSrv] = useState<ServerSettings | null>(null);
  const [srvError, setSrvError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expert, setExpert] = useState(false);

  const loadServer = () => {
    if (!c) return;
    c.getSettings().then(
      (r) => { setSrv(r); setSrvError(null); setDirty(false); },
      (e) => setSrvError(errorMessage(e)),
    );
  };

  useEffect(() => {
    restoreFocus('ADVANCED');
    loadServer();
  }, []);

  const patch = (p: Partial<ServerSettings>) => {
    if (!srv) return;
    setSrv({ ...srv, ...p } as ServerSettings);
    setDirty(true);
  };

  const saveServer = () => {
    if (!c || !srv || saving) return;
    setSaving(true);
    c.setSettings(srv).then(
      () => { setSaving(false); setDirty(false); toast(t('tvSettings.serverSaved')); },
      (e) => { setSaving(false); toast(errorMessage(e), 'error'); },
    );
  };

  const resetServer = () => {
    confirmDialog(t('tvSettings.resetServerAsk'), t('tv.marks.reset'), 'reset-server').then((ok) => {
      if (ok && c) {
        setSaving(true);
        c.resetSettings().then(
          () => { setSaving(false); loadServer(); },
          (e) => { setSaving(false); toast(errorMessage(e), 'error'); },
        );
      }
    });
  };

  const tmdb = srv && srv.TMDBSettings && typeof srv.TMDBSettings === 'object' ? (srv.TMDBSettings as TmdbConfig) : null;
  const editTmdb = () => {
    if (!tmdb) return;
    askText(t('serverSettings.tmdbTitle'), tmdb.APIKey || '', undefined, 'tmdb-key').then((key) => {
      if (key === null) return;
      const next = key.trim();
      if ((tmdb.APIKey || '') !== next) patch({ TMDBSettings: { ...tmdb, APIKey: next } });
    });
  };

  return (
    <FocusGroup focusKey="ADVANCED" className="screen settings">
      <h1>{t('settings.advanced')}</h1>
      <div class="row">
        <Button focusKey="adv-back" label={t('common.back')} onPress={() => goBack()} />
      </div>

      <h2>{activeServer.value ? t('tvSettings.serverNamed', { name: chosenServerName(activeServer.value) || activeServer.value.name }) : t('tvSettings.server')}</h2>
      {c && <div class="muted">{c.baseUrl}</div>}
      {srvError && <div class="banner-error">{srvError}</div>}
      {srv && (
        <div>
          {tmdb && (
            <div class="row">
              <div class="grow">
                {t('serverSettings.tmdbKey')}
                <div class="muted">{t('serverSettings.tmdbHint')}</div>
              </div>
              <Button focusKey="set-tmdb" label={tmdb.APIKey ? t('serverSettings.set') : t('serverSettings.notSet')} onPress={editTmdb} />
            </div>
          )}
          <ChoiceRow focusKey="set-cacheSize" label={t('tvSettings.cacheSize')} value={srv.CacheSize} options={withCurrent(cacheOptions(), srv.CacheSize)} onChange={(v) => patch({ CacheSize: v })} />
          <div class="row">
            <Button focusKey="set-saveOnServer" label={dirty ? t('tvSettings.saveOnServerDirty') : t('tvSettings.saveOnServer')} onPress={saveServer} />
            <Button focusKey="set-expert" label={t('settings.expert')} onPress={() => setExpert((v) => !v)} />
          </div>
          {expert && (
            <div>
              <ChoiceRow focusKey="set-preload" label={t('tvSettings.preload')} value={srv.PreloadCache} options={withCurrent(preloadOptions(), srv.PreloadCache)} onChange={(v) => patch({ PreloadCache: v })} />
              <ChoiceRow focusKey="set-readahead" label={t('tvSettings.readahead')} value={srv.ReaderReadAHead} options={withCurrent(readaheadOptions(), srv.ReaderReadAHead)} onChange={(v) => patch({ ReaderReadAHead: v })} />
              <ChoiceRow focusKey="set-connsLimit" label={t('tvSettings.connsLimit')} value={srv.ConnectionsLimit} options={withCurrent(connsOptions(), srv.ConnectionsLimit)} onChange={(v) => patch({ ConnectionsLimit: v })} />
              <ChoiceRow focusKey="set-downLimit" label={t('tvSettings.downLimit')} value={srv.DownloadRateLimit} options={withCurrent(rateOptions(), srv.DownloadRateLimit)} onChange={(v) => patch({ DownloadRateLimit: v })} />
              <ChoiceRow focusKey="set-upLimit" label={t('tvSettings.upLimit')} value={srv.UploadRateLimit} options={withCurrent(rateOptions(), srv.UploadRateLimit)} onChange={(v) => patch({ UploadRateLimit: v })} />
              <ChoiceRow focusKey="set-disconnectAfter" label={t('tvSettings.disconnectAfter')} value={srv.TorrentDisconnectTimeout} options={withCurrent(disconnectOptions(), srv.TorrentDisconnectTimeout)} onChange={(v) => patch({ TorrentDisconnectTimeout: v })} />
              <ChoiceRow focusKey="set-trackTimecode" label={t('tvSettings.trackTimecode')} value={!!srv.TrackTimecode} options={onOff()} onChange={(v) => patch({ TrackTimecode: v })} />
              <div class="row">
                <Button focusKey="set-defaults" label={t('tvSettings.defaults')} onPress={resetServer} />
              </div>
            </div>
          )}
        </div>
      )}

      {!STORE_BUILD && (
        <>
          <ChoiceRow focusKey="set-updateOnStart" label={t('tvSettings.updateOnStart')} value={s.updateCheck} options={onOff()} onChange={(v) => updateSettings({ updateCheck: v })} />
          <ChoiceRow focusKey="adv-beta" label={t('settings.betaTitle')} value={s.betaUpdates} options={onOff()} onChange={(v) => updateSettings({ betaUpdates: v })} />
          <div class="muted">{t('settings.betaHint')}</div>
        </>
      )}
      <ChoiceRow focusKey="adv-diagnostics" label={t('settings.diagnosticsTitle')} value={s.diagnostics} options={onOff()} onChange={(v) => updateSettings(STORE_BUILD ? { diagnostics: v, diagnosticsTouched: true } : { diagnostics: v })} />
      <div class="muted">{STORE_BUILD ? t('settings.diagnosticsHintStore') : t('settings.diagnosticsHint')}</div>

      <h2>{t('tvSettings.log')}</h2>
      <LogBrief />

      <div class="row" style={{ marginTop: '16px' }}>
        <Button
          focusKey="set-resetApp"
          label={t('tvSettings.resetApp')}
          onPress={() => confirmDialog(t('tvSettings.resetAppAsk'), t('tv.marks.reset'), 'reset-app').then((ok) => { if (ok) resetSettings(); })}
        />
      </div>
      <div class="muted">{t('settings.tmdbData')}</div>
    </FocusGroup>
  );
}
