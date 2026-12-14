import { useEffect, useRef, useState } from 'preact/hooks';
import { t, tp } from '../../../src/i18n';
import { TvChip } from '../ui/TvChip';
import { showToast } from '../ui/toast';
import { LaunchError } from '../ui/LaunchError';
import { Icon, ICONS } from '../ui/Icon';
import { SubSheet } from '../ui/SubSheet';
import { HeadButton, ScreenHeader } from '../ui/ScreenHeader';
import { ReplaceSheet, libraryTorrentOf } from '../ui/ReplaceSheet';
import { useResultRows } from '../ui/useResultRows';
import { RawTitle, ReleaseChips, ResultThumb, releaseTitle } from '../ui/ReleaseRow';
import { Sheet } from '../ui/Sheet';
import { navigate } from '../nav';
import { useLongPress } from '../ui/longPress';
import { ShareMenu } from '../share/ShareMenu';
import { posterShare } from '../share/text';
import { sendShare } from '../share/send';
import { monitorNative } from '../monitor/native';
import { askNotifyOnce, lastCheck, monitorDoneCount, monitorVersion, reloadMonitor, useMonitorStatus } from '../monitor/ui';
import { betterLine, checkedLine, clock, dayWord, episodesLine, freshText, subRule } from '../monitor/text';
import { phoneSourceContext } from '../searchContext';
import { onlyAndroid } from '../platform/native';
import { client } from '../../../src/store/servers';
import { activeTv } from '../tv/tvStore';
import { torrents } from '../../../src/store/library';
import { saveWatch } from '../../../src/store/journal';
import { errorMessage } from '../../../src/api/http';
import { guessCategory } from '../../../src/lib/categoryGuess';
import { shortTitle } from '../../../src/lib/libraryView';
import { feedAll, feedSources } from '../../../src/sources/feed';
import { enabledSources } from '../../../src/sources/store';
import { filterQuality, sortResults, sourceName } from '../../../src/sources/view';
import type { SearchHandle } from '../../../src/sources/search';
import { FEED_CATEGORIES, type FeedCategory, type SourceResult } from '../../../src/sources/types';
import { applySeedRound, watchSeedVerify, type SeedMeasure, type SeedWatch } from '../../../src/sources/seedVerify';
import { FEED_FRESH_MS, feedFresh, loadFeed, storeFeedRefresh } from '../../../src/monitor/feedCache';
import { findingsOf, loadFound, loadSubs, markFindingsSeen, removeFindings, removeSubscription, subscriptionPoster, unseenCount } from '../../../src/monitor/subs';
import { backfillSubPosters } from '../../../src/monitor/subPoster';
import { posterInitials } from '../../../src/screens/library/Poster';
import { askConfirm } from '../ui/confirm';
import type { Subscription } from '../../../src/monitor/types';
import { libraryRange } from '../../../src/monitor/newEpisodes';
import { loadMonitorSettings } from '../../../src/monitor/settings';
import { BETTER_ID, EPISODES_ID, type Finding } from '../../../src/monitor/types';
import { FREE_SUBS_MAX, subsLimitReached, subsQuota, syncPaused } from '../../../src/monitor/limit';
import { monitorMax } from '../../../src/billing/entitlement';
import { billingSession, onBillingChange } from '../../../src/billing/session';
import { recheckPremium } from '../../../src/billing/recheck';
import { SubsLimitSheet } from '../ui/SubsLimitSheet';
import { Calendar } from './Calendar';
import { checkStateText, checkSubNow, checkingSubs, filterSubs, FINDINGS_CAP, loadSubsSort, matchFindings, saveSubsSort, sortLabel, sortSubs, SUBS_SORTS, type SubsSort } from '../monitor/subsView';
import { SubSwipeCard } from '../ui/SubSwipeCard';
import { TextField } from '../ui/TextField';

type Seg = 'feed' | 'subs' | 'calendar';

/** «Checking…» ends after this even without monitorDone (the background run is capped at 3 minutes). */
export const RUN_MAX_MS = 3 * 60 * 1000 + 15000;
const POLL_MS = 5000;
const catLabel = (c: FeedCategory): string => (c === 'movie' ? t('category.movie') : c === 'tv' ? t('category.tv') : t('news.anime'));

/** The segment, category and filter outlive the screen (another tab and back keeps them). */
const memo: { seg: Seg; cat: FeedCategory; hd: boolean; q: string } = { seg: 'feed', cat: 'movie', hd: false, q: '' };

// --- feed refresh: one run per category at a time; it fills the shared cache even if the screen is left
const runs: Partial<Record<FeedCategory, SearchHandle>> = {};
const failed: Partial<Record<FeedCategory, boolean>> = {};
/** When a refresh of a category got no answer: not asked again for FEED_FRESH_MS, unless «Refresh». */
const failedAt: Partial<Record<FeedCategory, number>> = {};
const listeners = new Set<() => void>();

function changed(): void {
  listeners.forEach((l) => l());
}

/** Asks the feed sources for `cat` unless the cache is fresh (or `force`); the screen follows through listeners. */
export function refreshFeed(cat: FeedCategory, force = false): void {
  if (runs[cat]) return;
  const now = Date.now();
  if (!force && feedFresh(cat, now)) return;
  const fail = failedAt[cat];
  if (!force && fail !== undefined && now - fail >= 0 && now - fail < FEED_FRESH_MS) return;
  const h = feedAll(phoneSourceContext(), cat, { onResult: changed });
  if (!h.sourceIds.length) return;
  runs[cat] = h;
  failed[cat] = false;
  changed();
  void h.done.then(() => {
    if (runs[cat] !== h) return;
    delete runs[cat];
    if (storeFeedRefresh(cat, h.results(), h.answered(), Date.now())) delete failedAt[cat];
    else {
      failed[cat] = true;
      failedAt[cat] = Date.now();
    }
    changed();
  });
}

/** Forgets the screen state and stops feed runs (tests). */
export function resetNews(): void {
  FEED_CATEGORIES.forEach((c) => {
    const h = runs[c];
    if (h) h.cancel();
    delete runs[c];
    delete failed[c];
    delete failedAt[c];
  });
  memo.seg = 'feed';
  memo.cat = 'movie';
  memo.hd = false;
  memo.q = '';
}

const FEED_HINT_KEY = 'omp.feedSitesHint';

function feedHintOff(): boolean {
  try {
    return localStorage.getItem(FEED_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function dedupeFeed(rows: SourceResult[]): SourceResult[] {
  const seen: { [k: string]: boolean } = {};
  const out: SourceResult[] = [];
  rows.forEach((r) => {
    const s = releaseTitle(r.Title || '');
    const k = (s.title + '|' + s.meta).toLowerCase();
    // only the same title and year (or season). A bare name stays, so two different releases are not merged.
    if (!s.title || !s.meta) {
      out.push(r);
      return;
    }
    if (seen[k]) return;
    seen[k] = true;
    out.push(r);
  });
  return out;
}

function feedCategoryOf(cat: FeedCategory): (r: SourceResult) => string {
  return (r) => (cat === 'movie' ? 'movie' : cat === 'tv' ? 'tv' : guessCategory(r.Title));
}

function Feed() {
  const [cat, setCatState] = useState<FeedCategory>(memo.cat);
  const [showHint, setShowHint] = useState(() => !feedHintOff());
  const [hd, setHdState] = useState(memo.hd);
  const [, setTick] = useState(0);
  const rows = useResultRows({ category: feedCategoryOf(cat), seedCode: 'P03.7', menu: true });
  void monitorVersion.value;

  useEffect(() => {
    const l = () => setTick((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  useEffect(() => {
    refreshFeed(cat);
  }, [cat]);

  const setCat = (c: FeedCategory) => {
    memo.cat = c;
    setCatState(c);
  };
  const setHd = (v: boolean) => {
    memo.hd = v;
    setHdState(v);
  };

  const names = enabledSources(feedSources()).map((s) => s.name);
  const cache = loadFeed(cat);
  const h = runs[cat];
  // while refreshing, the saved rows stay on screen; with nothing saved the answers stream in
  const list = cache && cache.results.length ? cache.results : h ? sortResults(h.results(), 'date') : [];
  const shown = filterQuality(list, hd ? '1080' : '');
  // the catalog rows get the same server seed check as the search top: one round per category visit,
  // the same 30-row batch and per-device rate. No session: nothing is asked and the tracker numbers stay.
  const feedRows = dedupeFeed(shown);
  const rowsRef = useRef<SourceResult[]>(feedRows);
  rowsRef.current = feedRows;
  const watchRef = useRef<SeedWatch | null>(null);
  const [measures, setMeasures] = useState<SeedMeasure[] | null>(null);
  useEffect(() => {
    setMeasures(null);
    const watch = watchSeedVerify({
      query: '',
      ctx: phoneSourceContext(),
      getRows: () => rowsRef.current,
      getPending: () => (runs[cat] ? runs[cat].pending().length : 0),
      onApply: (m) => setMeasures(m),
    });
    watchRef.current = watch;
    watch.notify();
    return () => {
      watch.cancel();
      watchRef.current = null;
    };
  }, [cat]);
  // rows stream in while the feed refreshes: nudge the watch after every render
  useEffect(() => {
    if (watchRef.current) watchRef.current.notify();
  });
  const checked = measures ? applySeedRound(feedRows, measures, true) : feedRows;
  const now = Date.now();
  const status: string[] = [];
  // the sites the saved rows came from; before the first answer, the switched-on ones
  const from = cache && cache.sources && cache.sources.length ? cache.sources.map(sourceName) : names;
  if (names.length) status.push(t('news.freshFrom', { sites: from.join(', ') }));
  if (cache) {
    const day = dayWord(cache.at, now);
    status.push(day ? t('news.updatedDayAt', { day: day, time: clock(cache.at) }) : t('news.updatedAt', { time: clock(cache.at) }));
  }
  if (h) status.push(t('news.updating'));
  else if (failed[cat]) status.push(t('news.noAnswer'));

  return (
    <>
      <div class="m-chips">
        {FEED_CATEGORIES.map((c) => (
          <button key={c} type="button" class={'m-chip' + (cat === c ? ' on' : '')} aria-pressed={cat === c} onClick={() => setCat(c)}>
            {catLabel(c)}
          </button>
        ))}
        <button type="button" class={'m-chip' + (hd ? ' on' : '')} aria-pressed={hd} onClick={() => setHd(!hd)}>
          1080p+
        </button>
      </div>
      {names.length === 0 && showHint ? (
        <div class="m-hint-warn m-feed-banner">
          <span class="m-grow">{t('news.enableSites')}</span>
          <button
            type="button"
            class="m-icon-btn"
            aria-label={t('common.close')}
            onClick={() => {
              try {
                localStorage.setItem(FEED_HINT_KEY, '1');
              } catch {
                // the hint stays dismissed for this visit even if storage is blocked
              }
              setShowHint(false);
            }}
          >
            ×
          </button>
        </div>
      ) : names.length === 0 ? null : (
        <div class="m-news-status m-muted m-small" role="status">
          <span class="m-grow">{status.join(' · ')}</span>
          <button type="button" class="m-btn-text" disabled={!!h} onClick={() => refreshFeed(cat, true)}>
            {t('news.refresh')}
          </button>
        </div>
      )}
      {rows.error && <LaunchError message={rows.error} />}
      {names.length > 0 && !h && shown.length === 0 && (
        <div class="m-muted">{list.length ? t('news.noHd') : failed[cat] ? t('news.noAnswerLater') : t('news.empty')}</div>
      )}
      <div class="m-results">{checked.map((r) => rows.card(r))}</div>
      {rows.sheets}
    </>
  );
}

/** «Watch on TV?» for a finding opened from a notification: playback starts only with this tap. */
export function WatchPrompt({ title, onWatch, onDismiss }: { title: string; onWatch: () => void; onDismiss: () => void }) {
  return (
    <div class="m-hint-warn m-watch-prompt" role="group" aria-label={t('news.watchOnTv')}>
      <div>{t('news.watchAsk', { title: title })}</div>
      <div class="m-result-actions">
        <span class="m-grow" />
        <button type="button" class="m-btn m-btn-secondary m-btn-sm" onClick={onDismiss}>
          {t('news.notNow')}
        </button>
        <button type="button" class="m-btn m-btn-primary m-btn-sm" onClick={onWatch}>
          {t('news.watchOnTv')}
        </button>
      </div>
    </div>
  );
}

function scrollToHighlight(): void {
  const el = document.querySelector('[data-highlight]') as HTMLElement | null;
  if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center' });
}

function posterHue(id: string): number {
  let n = 0;
  for (let i = 0; i < id.length; i++) n = (n + id.charCodeAt(i)) % 4;
  return n;
}

/** The stored poster, or a letter tile only after a lookup found nothing. A blank slot means the lookup is still running. */
function SubPoster({ s }: { s: Subscription }) {
  const url = subscriptionPoster(s);
  const [broken, setBroken] = useState(false);
  if (url && !broken) {
    return <img class="m-sub-poster" src={url} alt="" width={40} height={60} onError={() => setBroken(true)} />;
  }
  if (!s.noPoster && !broken) return <span class="m-sub-poster" />;
  const label = (s.catalog && s.catalog.title) || s.query;
  return (
    <span class={'m-sub-poster m-sub-ph m-disc-ph-' + posterHue(s.id)} aria-hidden="true">
      {posterInitials(label)}
    </span>
  );
}

function SubBody(p: { s: Subscription; off: boolean; n: number }) {
  const busy = checkingSubs.value.indexOf(p.s.id) >= 0;
  // what the last manual check said: the toast is gone in seconds, and a check started here and finished after
  // the person left the screen had nothing to show when they came back
  const state = busy ? '' : checkStateText(p.s.id) || '';
  return (
    <>
      <SubPoster s={p.s} />
      <span class="m-sub-text">
        <span class="m-sub-q">{p.s.query}</span>
        <span class="m-muted m-small">{subRule(p.s)}</span>
        {p.off && <span class="m-small m-sub-paused-note">{t('monitor.limit.paused')}</span>}
        {busy && <span class="m-small m-sub-checking" data-sub-checking>{t('news.checking')}</span>}
        {!busy && state && <span class="m-small m-muted" data-sub-state>{state}</span>}
      </span>
      {p.n > 0 && <span class="m-fresh">{freshText(p.n)}</span>}
    </>
  );
}

/** A typed subscription: a tap opens its findings. No long press, so the tap stays as it was. */
function PlainSub(p: { s: Subscription; off: boolean; n: number }) {
  return (
    <button
      type="button"
      class={'m-sub-row' + (p.off ? ' m-sub-paused' : '')}
      data-paused={p.off ? '' : undefined}
      onClick={() => navigate({ name: 'subFindings', id: p.s.id })}
    >
      <SubBody s={p.s} off={p.off} n={p.n} />
    </button>
  );
}

/** «Хочу посмотреть» keeps the catalog title: a tap still opens findings, a long press shares the card. */
function WantSub(p: { s: Subscription; off: boolean; n: number }) {
  const cat = p.s.catalog!;
  const [menu, setMenu] = useState(false);
  const press = useLongPress(
    () => setMenu(true),
    () => navigate({ name: 'subFindings', id: p.s.id }),
  );
  return (
    <>
      <button
        type="button"
        class={'m-sub-row' + (p.off ? ' m-sub-paused' : '')}
        data-paused={p.off ? '' : undefined}
        {...press}
      >
        <SubBody s={p.s} off={p.off} n={p.n} />
      </button>
      {menu && (
        <ShareMenu
          label={cat.title}
          onClose={() => setMenu(false)}
          onShare={() => void sendShare(posterShare(cat))}
        />
      )}
    </>
  );
}

function removeSub(s: Subscription): void {
  void askConfirm(t('monitor.sub.deleteAsk', { query: s.query }), t('common.delete'), { destructive: true, testId: 'PD47' }).then((ok) => {
    if (!ok) return;
    removeSubscription(s.id);
    reloadMonitor();
    showToast(t('monitor.sub.deleted'));
  });
}

function SubLine(p: { s: Subscription; off: boolean; n: number }) {
  const [menu, setMenu] = useState(false);
  return (
    <>
    <SubSwipeCard id={p.s.id} onCheck={() => void checkSubNow(p.s.id)} onDelete={() => removeSub(p.s)}>
      <div class="m-sub-card">
        {p.s.catalog ? <WantSub s={p.s} off={p.off} n={p.n} /> : <PlainSub s={p.s} off={p.off} n={p.n} />}
        <button
          type="button"
          class="m-icon-btn m-sub-menu tm"
          data-code="P03.4"
          data-sub-remove={p.s.id}
          aria-label={t('library.actions')}
          aria-haspopup="dialog"
          onClick={() => setMenu(true)}
        >
          <Icon d="M5 12h.01M12 12h.01M19 12h.01" size={18} />
        </button>
      </div>
    </SubSwipeCard>
    {menu && (
      <Sheet label={t('library.actions')} onClose={() => setMenu(false)}>
        <button
          type="button"
          class="m-btn m-btn-secondary m-danger"
          onClick={() => {
            setMenu(false);
            removeSub(p.s);
          }}
        >
          {t('common.delete')}
        </button>
      </Sheet>
    )}
    </>
  );
}

function Subs({ finding, watch, running }: { finding?: string; watch?: boolean; running: boolean }) {
  void monitorVersion.value;
  const [polling, setPolling] = useState(false);
  // while «Checking…» shows, Android's state is asked again every few seconds (a stale «running» never sticks)
  const status = useMonitorStatus(polling ? POLL_MS : 0);
  const [editing, setEditing] = useState(false);
  const [replace, setReplace] = useState<{ f: Finding; watch: boolean } | null>(null);
  const [prompt, setPrompt] = useState(!!watch);
  const rows = useResultRows({ seedCode: 'P03.7' });
  const [query, setQueryState] = useState(memo.q);
  const [sort, setSort] = useState<SubsSort>(loadSubsSort);
  const setQuery = (q: string) => {
    memo.q = q;
    setQueryState(q);
  };
  const pickSort = (m: SubsSort) => {
    saveSubsSort(m);
    setSort(m);
  };
  const [, setBillingTick] = useState(0);
  // the OMP subscription switched on or off (a code, /v1/me): the cap and the pause follow
  useEffect(() => onBillingChange(() => setBillingTick((n) => n + 1)), []);
  useEffect(() => {
    // over the cap: ask /v1/me once per visit, so a renewal paid in the bot lifts the pause without opening «Аккаунт»
    if (!billingSession() || loadSubs().length <= FREE_SUBS_MAX) return;
    recheckPremium(phoneSourceContext(), 'resume', Date.now(), { force: true }).then(
      () => setBillingTick((n) => n + 1),
      () => undefined,
    );
  }, []);
  const [limitOpen, setLimitOpen] = useState(false);
  const subs = loadSubs();
  const cap = monitorMax();
  // also records the pause, so a subscription that leaves it gets a quiet first check (limit.ts)
  const paused = syncPaused(subs, cap);
  const quota = subsQuota(subs, cap);
  const searching = !!query.trim();
  const shownSubs = filterSubs(sortSubs(subs, sort), query);
  const found = matchFindings(query, loadFound(), FINDINGS_CAP, sort, subs);
  const eps = findingsOf(EPISODES_ID);
  const better = findingsOf(BETTER_ID);
  const settings = loadMonitorSettings();

  // the cards are on screen: new episodes and better releases count as looked at
  useEffect(() => {
    if (unseenCount(EPISODES_ID) > 0 || unseenCount(BETTER_ID) > 0) {
      markFindingsSeen(EPISODES_ID);
      markFindingsSeen(BETTER_ID);
      reloadMonitor();
    }
  }, [monitorVersion.value]);
  useEffect(() => {
    if (finding) scrollToHighlight();
  }, [finding]);
  useEffect(() => setPrompt(!!watch), [finding, watch]);
  // posters missing at add time (a search, a season reminder, an old row) are filled in here
  useEffect(() => {
    backfillSubPosters();
  }, [monitorVersion.value]);

  const last = lastCheck(status);
  const checking = running || !!(status && status.running);
  useEffect(() => setPolling(checking), [checking]);
  const line = checking
    ? t('news.checking')
    : checkedLine({ last: last ? last.at : null, next: status && status.nextRun ? status.nextRun : null, enabled: settings.enabled, now: Date.now() });

  // «Watch on TV» on a new-episodes card: replace first (history and settings move), then watch the new torrent
  const replaceAndWatch = (f: Finding) => {
    if (!activeTv.value) return navigate({ name: 'tv' });
    setReplace({ f, watch: true });
  };
  const watchReplaced = (hash: string, title: string) => void rows.watch(hash, title);

  const unwatch = async (f: Finding) => {
    const c = client.value;
    if (!c) return showToast(t('errors.noServerSelected'));
    const tor = libraryTorrentOf(f);
    try {
      if (!tor) {
        // not in the loaded list: when the server really has no such torrent, nothing is left to switch off
        const all = await c.list();
        const hash = f.episodes!.torrentHash.toLowerCase();
        if (!all.some((x) => x.hash.toLowerCase() === hash)) {
          removeFindings(EPISODES_ID, f.key);
          reloadMonitor();
          return;
        }
      }
      await saveWatch(c, { hash: tor ? tor.hash : f.episodes!.torrentHash }, false);
      removeFindings(EPISODES_ID, f.key);
      reloadMonitor();
      showToast(t('news.unwatched', { title: shortTitle(f.episodes!.torrentTitle) }));
    } catch (e) {
      showToast(errorMessage(e));
    }
  };

  // «Скрыть»: the card goes; its rank stays seen, so only a higher rank of the film is reported again
  const hide = (f: Finding) => {
    removeFindings(BETTER_ID, f.key);
    reloadMonitor();
  };

  return (
    <>
      <div class="m-muted m-small" role="status" data-monitor-status>
        {line}
      </div>
      {quota && (
        <div class={'m-subs-quota' + (quota.used >= quota.max ? ' full' : '')} data-subs-quota aria-label={t('monitor.limit.quotaAria', quota)}>
          {' · ' + t('monitor.limit.quota', quota)}
        </div>
      )}
      {subs.length === 0 && <div class="m-muted m-small">{t('news.noSubs')}</div>}
      {subs.length > 0 && (
        <div class="m-subs-search">
          <TextField
            class="m-input m-lib-search m-grow"
            type="search"
            data-subs-search
            aria-label={t('news.subsSearch')}
            placeholder={t('news.subsSearchShort')}
            value={query}
            clearAttrs={{ 'data-subs-clear': '' }}
            clearLabel={t('news.clearSearch')}
            onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
          />
        </div>
      )}
      {subs.length > 1 && (
        <div class="m-chips m-subs-sort" role="group" aria-label={t('add.sort')}>
          <span class="m-muted m-small m-subs-sort-label">{t('add.sort') + ':'}</span>
          {SUBS_SORTS.map((m) => (
            <button key={m} type="button" class={'m-chip' + (sort === m ? ' on' : '')} aria-pressed={sort === m} onClick={() => pickSort(m)}>
              {sortLabel(m)}
            </button>
          ))}
        </div>
      )}
      {searching && shownSubs.length === 0 && subs.length > 0 && <div class="m-muted m-small">{t('news.noSubsMatch')}</div>}
      {shownSubs.map((s) => {
        const n = unseenCount(s.id);
        const off = paused[s.id] === true;
        return <SubLine key={s.id} s={s} off={off} n={n} />;
      })}
      {searching && (
        <div data-found-releases>
          <div class="m-set-label">{t('news.foundReleases')}</div>
          {found.shown.length === 0 && <div class="m-muted m-small">{t('news.noFindingsMatch')}</div>}
          <div class="m-results">{found.shown.map((f) => rows.card(f.result))}</div>
          {found.more > 0 && <div class="m-muted m-small">{tp('news.moreFindings', found.more)}</div>}
        </div>
      )}
      <button type="button" class="m-sub-new" onClick={() => (subsLimitReached() ? setLimitOpen(true) : setEditing(true))}>
        {t('news.newSub')}
      </button>
      <div class="m-set-label">{t('news.episodesHead')}</div>
      {rows.error && <LaunchError message={rows.error} />}
      {eps.map((f) => {
        const e = f.episodes!;
        const tor = libraryTorrentOf(f);
        const have = tor ? libraryRange(tor) : null;
        const hl = !!finding && f.key === finding;
        return (
          <div key={f.key} class={'m-ep-card' + (hl ? ' m-hl' : '')} data-highlight={hl ? '' : undefined}>
            <div class="m-rel-top">
              <ResultThumb title={e.torrentTitle} poster={tor ? tor.poster : undefined} />
              <div class="m-rel-text">
                <div class="m-ep-card-title">{shortTitle(e.torrentTitle) + ' · ' + t('library.season', { n: e.season })}</div>
                <div class="m-accent m-small">{episodesLine(e, have && have.from !== undefined ? have.from : 1)}</div>
                <ReleaseChips raw={f.result.Title} />
                <RawTitle raw={f.result.Title} />
              </div>
            </div>
            {hl && prompt && (
              <WatchPrompt title={shortTitle(f.result.Title)} onDismiss={() => setPrompt(false)} onWatch={() => replaceAndWatch(f)} />
            )}
            <div class="m-result-actions">
              <button
                type="button"
                class="m-btn m-btn-primary m-btn-sm"
                aria-label={t('news.replaceAria', { title: shortTitle(e.torrentTitle) })}
                onClick={() => setReplace({ f, watch: false })}
              >
                {t('news.replace')}
              </button>
              <button
                type="button"
                class="m-btn m-btn-secondary m-btn-sm"
                aria-label={t('news.unwatchAria', { title: shortTitle(e.torrentTitle) })}
                onClick={() => void unwatch(f)}
              >
                {t('news.unwatch')}
              </button>
            </div>
          </div>
        );
      })}
      <div class="m-muted m-small">
        {settings.episodes
          ? t('news.epsOn')
          : t('news.epsOff')}
      </div>
      <div class="m-set-label">{t('news.betterHead')}</div>
      {better.map((f) => {
        const name = shortTitle(f.better!.torrentTitle);
        const hl = !!finding && f.key === finding;
        const tor = libraryTorrentOf(f);
        return (
          <div key={f.key} class={'m-ep-card' + (hl ? ' m-hl' : '')} data-better="" data-highlight={hl ? '' : undefined}>
            <div class="m-rel-top">
              <ResultThumb title={f.better!.torrentTitle} poster={tor ? tor.poster : undefined} />
              <div class="m-rel-text">
                <div class="m-ep-card-title">{name}</div>
                <div class="m-accent m-small">{betterLine(f.better!)}</div>
                <RawTitle raw={f.result.Title} />
              </div>
            </div>
            {hl && prompt && (
              <WatchPrompt title={shortTitle(f.result.Title)} onDismiss={() => setPrompt(false)} onWatch={() => replaceAndWatch(f)} />
            )}
            <div class="m-result-actions">
              <button
                type="button"
                class="m-btn m-btn-primary m-btn-sm"
                aria-label={t('news.replaceAria', { title: name })}
                onClick={() => setReplace({ f, watch: false })}
              >
                {t('news.replace')}
              </button>
              <button type="button" class="m-btn m-btn-secondary m-btn-sm" aria-label={t('news.hideAria', { title: name })} onClick={() => hide(f)}>
                {t('common.hide')}
              </button>
            </div>
          </div>
        );
      })}
      <div class="m-muted m-small">{settings.better ? t('news.betterOn') : t('news.betterOff')}</div>
      <button type="button" class="m-set-row m-set-pick m-news-monitor" data-monitor-row onClick={() => navigate({ name: 'monitor' })}>
        <span class="m-news-monitor-l">
          <Icon d={ICONS.monitor} size={20} />
          <span>{t('news.monitorSettings')}</span>
        </span>
        <span class="m-muted" aria-hidden="true">›</span>
      </button>
      {editing && <SubSheet onClose={() => setEditing(false)} />}
      {limitOpen && <SubsLimitSheet onClose={() => setLimitOpen(false)} />}
      {replace && (
        <ReplaceSheet
          finding={replace.f}
          thenWatch={replace.watch}
          onReplaced={replace.watch ? watchReplaced : undefined}
          onClose={() => setReplace(null)}
        />
      )}
      {rows.sheets}
    </>
  );
}

export function News({ seg, finding, watch }: { seg?: Seg; finding?: string; watch?: boolean }) {
  const [current, setCurrent] = useState<Seg>(seg || memo.seg);
  const [running, setRunning] = useState(false);
  const done = monitorDoneCount.value;
  useEffect(() => {
    // monitoring is on by default: the first visit here counts as switching it on (asked once)
    if (loadMonitorSettings().enabled) void askNotifyOnce().catch(() => {});
  }, []);
  useEffect(() => {
    if (seg) {
      memo.seg = seg;
      setCurrent(seg);
    }
  }, [seg, finding, watch]);
  // a finished background run ends «Проверяю…»; so does a run that never reports back (Android's 3-minute cap)
  useEffect(() => setRunning(false), [done]);
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setRunning(false), RUN_MAX_MS);
    return () => clearTimeout(timer);
  }, [running]);

  const pick = (s: Seg) => {
    memo.seg = s;
    setCurrent(s);
  };
  const fresh = unseenCount();

  const runNow = () => {
    if (!monitorNative.available) return showToast(onlyAndroid());
    setRunning(true);
    monitorNative.runNow().then(
      () => showToast(t('news.runToast')),
      (e) => {
        setRunning(false);
        showToast(errorMessage(e));
      },
    );
  };

  return (
    <div class="m-screen" data-route="news">
      <ScreenHeader title={t('news.title')}>
        {current === 'subs' ? (
          <HeadButton d={ICONS.refresh} label={t('news.checkNow')} disabled={running} spin={running} data={{ 'data-check-now': '' }} onClick={runNow} />
        ) : (
          <TvChip />
        )}
        <HeadButton d={ICONS.monitor} label={t('news.monitorSettings')} data={{ 'data-monitor-gear': '' }} onClick={() => navigate({ name: 'monitor' })} />
      </ScreenHeader>
      <div class="m-seg" role="tablist" aria-label={t('news.title')}>
        <button type="button" role="tab" aria-selected={current === 'feed'} class={(current === 'feed' ? 'on' : '') + ' tm'} data-code="P03.1" onClick={() => pick('feed')}>
          {t('news.feed')}
        </button>
        {/* «Подписки · 2 новых» did not fit a third of a phone and wrapped: the count is a small pill, the full text is the label */}
        <button
          type="button"
          role="tab"
          aria-selected={current === 'subs'}
          aria-label={fresh > 0 ? t('news.subsFresh', { fresh: freshText(fresh) }) : undefined}
          class={(current === 'subs' ? 'on' : '') + ' tm'}
          data-code="P03.2"
          onClick={() => pick('subs')}
        >
          {t('news.subs')}
          {fresh > 0 && (
            <span class="m-seg-count" aria-hidden="true">
              {fresh > 99 ? '99+' : fresh}
            </span>
          )}
        </button>
        <button type="button" role="tab" aria-selected={current === 'calendar'} class={(current === 'calendar' ? 'on' : '') + ' tm'} data-code="P03.3" onClick={() => pick('calendar')}>
          {t('news.calendar')}
        </button>
      </div>
      {current === 'feed' ? <Feed /> : current === 'calendar' ? <Calendar /> : <Subs finding={finding} watch={watch} running={running} />}
    </div>
  );
}
