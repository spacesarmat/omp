import { useEffect } from 'preact/hooks';
import { effect } from '@preact/signals';
import { App as CapApp } from '@capacitor/app';
import { parseBillingDeepLink } from '../../src/billing/deepLink';
import { flushTitleLink, queueTitleLink } from './share/open';
import { applyPairUrl, isPairUrl } from './share/pairOpen';
import { setPendingBillingCode } from '../../src/billing/session';
import { loadPhoneReferral } from './lib/referralLoad';
import { currentRoute, goBack, navigate, switchTab, setPendingLink, type MRoute } from './nav';
import { storeHiddenRoute } from '../../src/storeMode';
import { activeServer, client } from '../../src/store/servers';
import { refreshTorrents } from '../../src/store/library';
import { native } from './platform/native';
import { audioLaunch, rememberAudio } from './audiobooks/launch';
import { NavBar, TAB_IDS, visibleTabIds, type Tab } from './ui/NavBar';
import { isDesktopBuild } from './desktop/runtime';
import { DesktopSidebar } from './desktop/DesktopSidebar';
import { installDesktopExtras } from './desktop/installDesktop';
import './desktop/desktop.css';
import { Toast, showToast } from './ui/toast';
import { ConfirmHost } from './ui/confirm';
import { CertChangedSheet } from './ui/CertChangedSheet';
import { catalogMode, setCatalogMode } from './catalog/phoneCatalog';
import { Connect } from './screens/Connect';
import { Library } from './screens/Library';
import { Settings, runBackgroundPhoneUpdate } from './screens/Settings';
import { installPhoneCloudflare } from './cloudflare';
import {
  autostartLocal,
  checkLocalServerUpdate,
  installLocalUpdateChecks,
  localUpdatePrompt,
  watchLocalServer,
} from './server/localServer';
import { readPhoneAbi, readPhonePlayerVersion, readPhoneTorr } from './server/componentProbe';
import { checkComponentUpdates, componentPrompt, installComponentChecks } from '../../src/store/componentUpdates';
import { MiniPlayer } from './ui/MiniPlayer';
import { UpdateSheet } from './ui/UpdateSheet';
import { LocalUpdateSheet } from './ui/LocalUpdateSheet';
import { ComponentUpdateSheet } from './ui/ComponentUpdateSheet';
import { runBack } from './ui/backStack';
import { WhatsNewSheet } from './ui/WhatsNewSheet';
import { DonateSheet } from './ui/DonateSheet';
import { syncSupport, localSupportUntil } from './donate';
import { torrents } from '../../src/store/library';
import { checkWhatsNew } from '../../src/store/whatsNew';
import { Onboarding } from './ui/Onboarding';
import { Setup } from './ui/Setup';
import { HintHost } from './ui/Hint';
import { TestModeHost } from './testmode/host';
import { ElementLabelsHost } from '../../src/testmode/elements';
import { markPhoneUi } from '../../src/testmode/active';
import { armOnboardingBoot, holdOnboarding, onboardingVisible, setupHandoff, setupNotice, setupStep, setupVisible, trackOnboardingBoot } from '../../src/onboarding/gate';
import { phoneChangelog } from './lib/phoneChangelog';
import { APP_VERSION } from '../../src/version';
import { updatePrompt, installUpdateChecks } from '../../src/store/updates';
import { tvState, warmUp, cancelWarmUp } from './tv/tvClient';
import { activeTv } from './tv/tvStore';
import { installFoundTvWatchers, refreshFoundTvScan } from './tv/foundTvDiscovery';
import { startPlayerLink, attachIfOmpForeground, linkStatus } from './tv/playerLink';
import { installTabSwipe } from './ui/tabSwipe';
import { monitorNative } from './monitor/native';
import { reloadLog } from '../../src/lib/log';
import { Fragment } from 'preact';
import { dictVersion, lang, t, type Lang } from '../../src/i18n';
import { applySchedule, monitorFinished, notifyBlocked, openNewsLink, reloadMonitor, startupNotify } from './monitor/ui';
import { installPhoneSubPosters } from './monitor/posters';
import { lazyScreen } from './lib/lazyScreen';
import { WifiPrompt } from './servers/WifiBox';
import './mobile.css';

// Secondary screens are loaded on demand so the initial bundle stays small.
// The three always-reachable roots (Connect, Library, Settings) stay eager.
const Tv = lazyScreen(() => import('./screens/Tv'), 'Tv');
const Faq = lazyScreen(() => import('./screens/Faq'), 'Faq');
const Log = lazyScreen(() => import('./screens/Log'), 'Log');
const Backup = lazyScreen(() => import('./screens/Backup'), 'Backup');
const InstallAssistant = lazyScreen(() => import('./screens/InstallAssistant'), 'InstallAssistant');
const Sources = lazyScreen(() => import('./screens/Sources'), 'Sources');
const FlareSolverr = lazyScreen(() => import('./screens/FlareSolverr'), 'FlareSolverr');
const SourceSite = lazyScreen(() => import('./screens/SourceSite'), 'SourceSite');
const Torrent = lazyScreen(() => import('./screens/Torrent'), 'Torrent');
const Add = lazyScreen(() => import('./screens/Add'), 'Add');
const LocalServer = lazyScreen(() => import('./screens/LocalServer'), 'LocalServer');
const Remote = lazyScreen(() => import('./screens/Remote'), 'Remote');
const NowPlaying = lazyScreen(() => import('./screens/NowPlaying'), 'NowPlaying');
const Account = lazyScreen(() => import('./screens/Account'), 'Account');
const Invite = lazyScreen(() => import('./screens/Invite'), 'Invite');
const Advanced = lazyScreen(() => import('./screens/Advanced'), 'Advanced');
const VideoPlayer = lazyScreen(() => import('./screens/VideoPlayer'), 'VideoPlayer');
const WatchFrom = lazyScreen(() => import('./screens/WatchFrom'), 'WatchFrom');
const ServerSettings = lazyScreen(() => import('./screens/ServerSettings'), 'ServerSettings');
const News = lazyScreen(() => import('./screens/News'), 'News');
const SubFindings = lazyScreen(() => import('./screens/SubFindings'), 'SubFindings');
const Monitor = lazyScreen(() => import('./screens/Monitor'), 'Monitor');
const TitleCard = lazyScreen(() => import('./screens/catalog/TitleCard'), 'TitleCard');
const SeasonCard = lazyScreen(() => import('./screens/catalog/SeasonCard'), 'SeasonCard');
const Series = lazyScreen(() => import('./screens/Series'), 'Series');
const Person = lazyScreen(() => import('./screens/catalog/Person'), 'Person');
const Audiobooks = lazyScreen(() => import('./audiobooks/Audiobooks'), 'Audiobooks');
const AudiobookSearch = lazyScreen(() => import('./audiobooks/Search'), 'AudiobookSearch');
const MyBooks = lazyScreen(() => import('./audiobooks/MyBooks'), 'MyBooks');
const Book = lazyScreen(() => import('./audiobooks/Book'), 'Book');
const AudioPlayer = lazyScreen(() => import('./audiobooks/Player'), 'AudioPlayer');

// test-mode labels read the phone size (P11.20)
markPhoneUi();

const TABS: string[] = TAB_IDS;

/** «Каталог»: a second Back within this long after the first one sends the app to the background. */
export const BACK_AGAIN_MS = 2000;
let firstBackAt = -Infinity;

/** Tests: forget the first press. */
export function resetBackPress(): void {
  firstBackAt = -Infinity;
}

/**
 * Android Back: an open sheet closes, a nested screen goes back; the root of another tab switches to «Каталог»
 * (like its tab), «Обзор» to «Мои»; on «Мои» the first press asks for a second one, which (within 2 s) sends the
 * app to the background instead of closing it.
 */
export function handleBack(): void {
  if (runBack()) return;
  if (goBack()) return;
  const name = currentRoute.peek().name;
  if (name !== 'library' && TABS.indexOf(name) >= 0) {
    firstBackAt = -Infinity;
    switchTab({ name: 'library' });
    return;
  }
  if (name === 'library' && catalogMode.peek() !== 'mine') {
    firstBackAt = -Infinity;
    setCatalogMode('mine');
    return;
  }
  const now = Date.now();
  if (now - firstBackAt > BACK_AGAIN_MS) {
    firstBackAt = now;
    showToast(t('nav.backAgain'), BACK_AGAIN_MS);
    return;
  }
  firstBackAt = -Infinity;
  try {
    void Promise.resolve(CapApp.minimizeApp()).catch(() => {});
  } catch {
    /* not running inside Capacitor */
  }
}

/** A shared magnet opens «Добавить»; with no server yet it waits for the connect. */
function intakeMagnet(l: string): void {
  if (activeServer.value) {
    switchTab({ name: 'add', link: l });
    return;
  }
  setPendingLink(l);
  if (currentRoute.value.name !== 'connect') switchTab({ name: 'connect' });
}

/** Sends the resolved UI language to the native side now and on every change; returns the stopper. */
export function syncNativeLanguage(set: (l: Lang) => Promise<void> = (l) => native.setLanguage(l)): () => void {
  return effect(() => {
    void set(lang.value);
  });
}

export function App() {
  // the native copy (notifications, install assistant…) follows the page's language
  useEffect(() => syncNativeLanguage(), []);
  useEffect(() => {
    if (!isDesktopBuild()) return;
    return installDesktopExtras({
      onSearch: () => switchTab({ name: 'add' }),
      onBack: () => handleBack(),
      onOpenLink: (link) => intakeMagnet(link),
    });
  }, []);
  useEffect(() => {
    if (typeof native.takePendingUpdateResult !== 'function') return;
    let active = true;
    native.takePendingUpdateResult().then((result) => {
      if (active && result?.status === 'error') showToast(t('update.installFailed'));
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let remove: (() => void) | undefined;
    let cancelled = false;
    try {
      CapApp.addListener('backButton', handleBack)
        .then((h) => {
          if (cancelled) void h.remove();
          else remove = () => void h.remove();
        })
        .catch(() => {});
    } catch {
      /* browser without Capacitor */
    }
    return () => {
      cancelled = true;
      if (remove) remove();
    };
  }, []);

  // player link: listen to the TV; (re)attach on cold start, when the TV connects and when the app returns
  // to the foreground (attachIfOmpForeground skips a live link and a failed TV)
  useEffect(() => {
    startPlayerLink();
    // connect early (retrying while the TV wakes); the effect below attaches once connected
    if (activeTv.value) void warmUp();
    const stop = effect(() => {
      if (tvState.value === 'connected') void attachIfOmpForeground();
    });
    let remove: (() => void) | undefined;
    let cancelled = false;
    try {
      CapApp.addListener('appStateChange', (st) => {
        // the background page may have written new findings meanwhile; a TV that was off at the last scan may be on now
        if (st.isActive) {
          reloadMonitor();
          refreshFoundTvScan();
        }
        if (!st.isActive) {
          cancelWarmUp();
        } else if (tvState.value === 'connected') {
          void attachIfOmpForeground();
        } else if (activeTv.value) {
          void warmUp();
        }
      })
        .then((h) => {
          if (cancelled) void h.remove();
          else remove = () => void h.remove();
        })
        .catch(() => {});
    } catch {
      /* browser without Capacitor */
    }
    const stopWatchers = installFoundTvWatchers();
    return () => {
      cancelled = true;
      stop();
      stopWatchers();
      remove?.();
    };
  }, []);

  // magnet links shared into the app (cold start and while running)
  useEffect(() => {
    let off: (() => void) | undefined;
    try {
      trackOnboardingBoot(
        native.takePendingMagnet().then((l) => {
          if (l) intakeMagnet(l);
        }),
      ).catch(() => {});
      off = native.onMagnet(intakeMagnet);
    } catch {
      /* native layer unavailable */
    }
    return () => off?.();
  }, []);

  // the audiobook notification opens this player, not whichever screen was left open
  useEffect(() => {
    const open = (hash: string) => {
      if (!/^[0-9a-fA-F]{40}$/.test(hash)) return;
      holdOnboarding('audiobookPlayer');
      const launch = audioLaunch.value;
      navigate({ name: 'audiobookPlayer', hash, token: launch && launch.hash === hash ? launch.token : 0 });
    };
    let offOpen: (() => void) | undefined;
    let offAudio: (() => void) | undefined;
    try {
      trackOnboardingBoot(native.takePendingAudioOpen().then((h) => {
        if (h) open(h);
      })).catch(() => {});
      offOpen = native.onAudioOpen(open);
      offAudio = native.onAudio((s) => rememberAudio(s));
    } catch {
      /* native layer unavailable */
    }
    return () => {
      offOpen?.();
      offAudio?.();
    };
  }, []);

  // omp://billing?code=… from the Telegram bot (cold start + while running)
  useEffect(() => {
    function intakeBilling(url: string): void {
      const code = parseBillingDeepLink(url);
      if (!code) return;
      setPendingBillingCode(code);
      showToast(t('sources.billing.codeFromLink'));
      if (currentRoute.value.name !== 'account') {
        if (currentRoute.value.name !== 'settings') switchTab({ name: 'settings' });
        navigate({ name: 'account' });
      }
    }
    let remove: (() => void) | undefined;
    let cancelled = false;
    try {
      trackOnboardingBoot(
        CapApp.getLaunchUrl().then((res) => {
          if (!res || !res.url) return;
          if (queueTitleLink(res.url)) {
            flushTitleLink();
            return;
          }
          if (isPairUrl(res.url)) {
            void applyPairUrl(res.url);
            return;
          }
          intakeBilling(res.url);
        }),
      ).catch(() => {});
      CapApp.addListener('appUrlOpen', (ev) => {
        if (queueTitleLink(ev.url)) {
          flushTitleLink();
          return;
        }
        if (isPairUrl(ev.url)) {
          void applyPairUrl(ev.url);
          return;
        }
        intakeBilling(ev.url);
      })
        .then((h) => {
          if (cancelled) void h.remove();
          else remove = () => void h.remove();
        })
        .catch(() => {});
    } catch {
      /* browser without Capacitor */
    }
    return () => {
      cancelled = true;
      if (remove) remove();
    };
  }, []);

  // monitoring: (re)schedule the background check with the saved settings (idempotent), follow finished background
  // runs (reload the stores and the library) and open the findings of tapped notifications
  useEffect(() => {
    void applySchedule();
    // the notification permission: once when monitoring is on, and for a run that could not notify while OMP was closed
    if (activeServer.value) void startupNotify().catch(() => {});
    const offDone = monitorNative.onDone((summary) => {
      reloadLog(); // the background page wrote its summary to the log
      monitorFinished(summary);
      const c = client.value;
      if (c) void refreshTorrents(c).catch(() => {});
      if (summary && summary.notifyBlocked) void notifyBlocked().catch(() => {});
    });
    const offOpen = monitorNative.onOpen(openNewsLink);
    trackOnboardingBoot(
      monitorNative.takeOpen().then((url) => {
        if (url) openNewsLink(url);
      }),
    ).catch(() => {});
    return () => {
      offDone();
      offOpen();
    };
  }, []);

  // support code: the TVs learn it from the server's journal; a server (or a new one) without the mark gets it
  useEffect(
    () =>
      effect(() => {
        const list = torrents.value;
        const c = client.value;
        if (localSupportUntil.value) void syncSupport(c, list);
      }),
    [],
  );

  // embedded TorrServer: status, silent autostart (errors only go to the store), sync with the service
  useEffect(() => {
    void autostartLocal().catch(() => {});
    return watchLocalServer();
  }, []);

  // the visible Cloudflare check: searches on the phone and «Пройти на телефоне» from the paired Android TV
  useEffect(() => installPhoneCloudflare(), []);

  // «Что нового» once after an update
  useEffect(() => {
    checkWhatsNew(phoneChangelog(), APP_VERSION);
  }, []);

  // posters for subscriptions that were saved without one (and any added while this page is open)
  useEffect(() => {
    installPhoneSubPosters();
  }, []);

  // Setup waits until magnet, notification and billing intakes have applied their route.
  useEffect(() => armOnboardingBoot(), []);

  // background update check 3 s after start and on each return to OMP (at most hourly); honours the setting
  useEffect(
    () => installUpdateChecks((gap) => void runBackgroundPhoneUpdate(gap).catch(() => {})),
    [],
  );

  // TorrServer pin shipped with OMP: offer download when the on-disk binary is outdated
  useEffect(
    () => installLocalUpdateChecks(() => void checkLocalServerUpdate().catch(() => {})),
    [],
  );

  // 2160 Player on the device and the user's TorrServer, against the latest GitHub release
  useEffect(
    () => installComponentChecks((gap) => {
      void checkComponentUpdates({
        playerVersion: readPhonePlayerVersion,
        torr: readPhoneTorr,
        abi: readPhoneAbi,
        minIntervalMs: gap,
      }).catch(() => {});
    }),
    [],
  );

  const route = currentRoute.value;
  // a title link that arrived before a server was connected opens once Connect is left
  useEffect(() => {
    flushTitleLink();
  });
  const showTour = onboardingVisible('phone', route.name);
  const showSetup = !showTour && setupVisible(route.name, !!activeServer.value);
  // The phone TorrServer installer is the existing screen. When it connects, the wizard continues at the result.
  useEffect(() => {
    if (!setupHandoff.value) return;
    if (activeServer.value) {
      setupNotice.value = { name: activeServer.value.name, version: '' };
      setupStep.value = 'result';
      setupHandoff.value = false;
      return;
    }
    if (route.name !== 'localServer') setupHandoff.value = false;
  });
  const prompt = updatePrompt.value;
  const localPrompt = localUpdatePrompt.value;
  const componentOffer = componentPrompt.value;
  const tabRoot = TABS.includes(route.name);
  // the store build ships no screen that looks for other people's releases: a restored tab, a deep link or an
  // old notification lands on the library instead of opening one
  useEffect(() => {
    if (storeHiddenRoute(route.name)) switchTab({ name: 'library' });
  }, [route.name]);
  // a «Обзор» title card keeps the bottom tabs with «Каталог» highlighted
  const showNav = tabRoot || route.name === 'title' || route.name === 'seasonCard' || route.name === 'series' || route.name === 'person';
  // swipe left / right between the bottom tabs
  useEffect(() => {
    if (!tabRoot) return;
    return installTabSwipe({
      tabs: visibleTabIds(),
      current: () => currentRoute.value.name,
      screen: () => document.querySelector<HTMLElement>('.m-screen'),
      go: (tab) => switchTab({ name: tab } as MRoute),
    });
  }, [tabRoot, !!activeTv.value]);
  const showMini = (route.name === 'library' || route.name === 'remote') && linkStatus.value !== 'none';
  // a language change remounts the whole UI (t() does not subscribe components to the language)
  const desktop = isDesktopBuild();
  const navActive: Tab = route.name === 'title' || route.name === 'seasonCard' || route.name === 'series' || route.name === 'person' ? 'library' : (route.name as Tab);
  void dictVersion.value; // a pack that lands after the first frame redraws the text (t() does not subscribe)
  return (
    <Fragment key={lang.value}>
      {desktop && <DesktopSidebar active={navActive} />}
      {route.name === 'connect' ? (
        <Connect />
      ) : route.name === 'tv' ? (
        <Tv />
      ) : route.name === 'faq' ? (
        <Faq q={route.q} />
      ) : route.name === 'install' ? (
        <InstallAssistant key={route.ip ? 'steps:' + route.ip : 'find'} ip={route.ip} kind={route.kind} brand={route.brand} />
      ) : route.name === 'log' ? (
        <Log />
      ) : route.name === 'backup' ? (
        <Backup />
      ) : route.name === 'sources' ? (
        <Sources />
      ) : route.name === 'sourceSite' ? (
        <SourceSite id={route.id} />
      ) : route.name === 'flaresolverr' ? (
        <FlareSolverr />
      ) : route.name === 'library' ? (
        <Library />
      ) : route.name === 'news' ? (
        <News seg={route.seg} finding={route.finding} watch={route.watch} />
      ) : route.name === 'subFindings' ? (
        <SubFindings id={route.id} finding={route.finding} watch={route.watch} />
      ) : route.name === 'monitor' ? (
        <Monitor />
      ) : route.name === 'torrent' ? (
        <Torrent hash={route.hash} />
      ) : route.name === 'add' ? (
        <Add link={route.link} query={route.query} run={route.run} scope={route.scope} entry={route} />
      ) : route.name === 'nowPlaying' ? (
        <NowPlaying />
      ) : route.name === 'localServer' ? (
        <LocalServer />
      ) : route.name === 'serverSettings' ? (
        <ServerSettings url={route.url} />
      ) : route.name === 'videoPlayer' ? (
        <VideoPlayer />
      ) : route.name === 'watchFrom' ? (
        <WatchFrom />
      ) : route.name === 'account' ? (
        <Account />
      ) : route.name === 'invite' ? (
        <Invite load={loadPhoneReferral} />
      ) : route.name === 'advanced' ? (
        <Advanced />
      ) : route.name === 'remote' ? (
        <Remote />
      ) : route.name === 'series' ? (
        <Series key={route.key} seriesKey={route.key} />
      ) : route.name === 'person' ? (
        <Person key={route.id} id={route.id} label={route.label} />
      ) : route.name === 'title' ? (
        <TitleCard key={route.kind + ':' + route.id} kind={route.kind} id={route.id} />
      ) : route.name === 'seasonCard' ? (
        <SeasonCard key={route.id + ':' + route.season} id={route.id} season={route.season} />
      ) : route.name === 'audiobooks' ? (
        <Audiobooks />
      ) : route.name === 'audiobookSearch' ? (
        <AudiobookSearch />
      ) : route.name === 'audiobookMine' ? (
        <MyBooks />
      ) : route.name === 'audiobook' ? (
        <Book key={route.hash} hash={route.hash} />
      ) : route.name === 'audiobookPlayer' ? (
        <AudioPlayer key={route.token} hash={route.hash} token={route.token} />
      ) : (
        <Settings />
      )}
      {showSetup && <Setup />}
      {showTour && <Onboarding />}
      <HintHost blocked={showTour || showSetup} />
      {prompt && tabRoot && !showTour && !showSetup && <UpdateSheet info={prompt} />}
      {/* TorrServer after OMP sheet: pin arrives with the APK, binary still needs a separate download */}
      {!prompt && localPrompt && tabRoot && !showTour && !showSetup && <LocalUpdateSheet info={localPrompt} />}
      {!prompt && !localPrompt && componentOffer && tabRoot && !showTour && !showSetup && (
        <ComponentUpdateSheet key={componentOffer.kind + ':' + componentOffer.latest} offer={componentOffer} />
      )}
      {/* after an update: waits for the update sheet and for the connect/pairing flows (no nav bar there) */}
      {tabRoot && !prompt && !localPrompt && !componentOffer && !showTour && !showSetup && <WhatsNewSheet />}
      {tabRoot && <DonateSheet />}
      <CertChangedSheet />
      <ConfirmHost />
      <TestModeHost />
      <ElementLabelsHost phone />
      <WifiPrompt />
      <Toast />
      {showMini && route.name !== 'remote' && <div class="m-mini-pad" />}
      {showMini && route.name !== 'remote' && <MiniPlayer />}
      {showNav && !desktop && <NavBar active={navActive} />}
    </Fragment>
  );
}
