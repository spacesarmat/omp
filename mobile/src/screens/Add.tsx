import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../../src/i18n';
import { Icon, ICONS } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';
import { addCategories, guessCategory, magnetName } from '../../../src/lib/categoryGuess';
import { magnetInClipboard, rememberQuery, loadRecentQueries, readClipboardText } from '../lib/recentQueries';
import { stashFile } from '../../../src/api/torrentFiles';
import { TvChip } from '../ui/TvChip';
import { ScreenHeader } from '../ui/ScreenHeader';
import { showToast } from '../ui/toast';
import { LaunchError } from '../ui/LaunchError';
import { navigate, type SearchScope } from '../nav';
import { SearchMine } from './SearchMine';
import { CatalogResults } from './catalog/CatalogSearch';
import { activeTv } from '../tv/tvStore';
import { useTvLaunch, watchAddedOnPhone } from '../watch';
import { client } from '../../../src/store/servers';
import { rememberAdded } from '../../../src/store/library';
import { errorMessage } from '../../../src/api/http';
import { sourcesForSearch, type SearchHandle } from '../../../src/sources/search';
import { searchRecall } from '../../../src/sources/recallSearch';
import type { RecallHint } from '../../../src/sources/recall';
import { onSearchFailure, type CheckedHosts } from '../../../src/sources/cloudflareCheck';
import { allSources, onSourcesChange } from '../../../src/sources/registry';
import { enabledSources, onSourcePrefsChange } from '../../../src/sources/store';
import { getHealth } from '../../../src/sources/store';
import { getSource } from '../../../src/sources/registry';
import { online } from '../lib/online';
import { isTlsMessage, tlsText } from '../../../src/sources/tls';
import {
  ipBanNote,
  isCloudflare,
  progressText,
  resultKey,
  sortResults,
  sourceName,
  stableOrder,
  sortLabels,
  type SortKey,
} from '../../../src/sources/view';
import type { SourceResult } from '../../../src/sources/types';
import { loadSubs } from '../../../src/monitor/subs';
import { applyFilters, activeFilterCount, applyParsedFilters, clearFilterChip, episodeRole, filterChipList, filtersForStorage, parseRelease, qualityFiltered, relaxFilters, sinkUnknownSeasons, subQualityOf, voiceFiltered, type SearchFilters } from '../../../src/sources/filters';
import { partitionByYear, splitByQueries } from '../../../src/sources/relevance';
import { parseSearchQuery, type ParsedQuery } from '../../../src/sources/queryParse';
import { SearchSuggest } from './SearchSuggest';
import type { CatalogTitle } from '../../../src/catalog/tmdb';
import { catalogQuery, filterSeasonChips, titlesNameSeason, tmdbSeasonFacts, uniqueSeries, type TmdbSeasonFacts } from '../../../src/sources/filterSeasons';
import { phoneCatalog } from '../catalog/phoneCatalog';
import { FiltersSheet, loadSearchFilters, saveSearchFilters } from '../ui/FiltersSheet';
import { ResultCard } from '../ui/ResultCard';
import { requestShow, type ShowHit } from '../../../src/catalog/resultPosters';
import { groupSameTitles } from '../../../src/sources/groupTitles';
import { SubSheet } from '../ui/SubSheet';
import { addSearchResult, afterAdd, noteAlreadyHave, type RowBusy } from '../addResult';
import { monitorVersion } from '../monitor/ui';
import { phoneSourceContext } from '../searchContext';
import { orderSearch } from '../../../src/sources/seedRank';
import { searchPending } from '../../../src/sources/seedVerify';
import { deviceCaps, pickDefaultSource } from '../../../src/viewer/sourcePick';
import { lastLinkSpeed } from '../../../src/viewer/linkSpeed';
import { noteAlternatePool } from '../../../src/viewer/alternates';
import { connectionMetered, protectWarm, protectWarmLink, shouldPrebuffer, startWarm } from '../../../src/viewer/prebuffer';
import { asWarm } from '../../../src/viewer/warmClient';
import { settings } from '../../../src/store/settings';
import { applySeedRound, watchSeedVerify, type SeedMeasure } from '../../../src/sources/seedVerify';
import { filterByKind, getKindFilter, releaseKind, searchModeForKind, setKindFilter, type KindFilter } from '../../../src/lib/releaseKind';
import { kindFilterOptions } from '../../../src/sources/releaseRow';
import { TextField } from '../ui/TextField';
import { STORE_BUILD } from '../../../src/storeMode';

export { groupSameTitles };

const SEARCH = 'M5 11a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M20 20l-4.5-4.5';
const CHECK = 'M5 12l5 5l9-10';
const BELL = 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0';

function sameQuery(a: string, b: string): boolean {
  const n = (q: string) => q.replace(/\s+/g, ' ').trim().toLowerCase();
  return n(a) === n(b);
}

/** Above the results of a search: «Подписаться» (with the search's filters), or «Открыть» when already subscribed. */
function SubscribePlate({ query, onSubscribe }: { query: string; onSubscribe: () => void }) {
  const existing = loadSubs().filter((s) => sameQuery(s.query, query))[0];
  const [open, setOpen] = useState(false);
  return (
    <div class="m-sub-plate" data-plate="subscribe">
      {existing ? (
        <button type="button" class="m-btn m-btn-secondary m-btn-sm" onClick={() => navigate({ name: 'subFindings', id: existing.id })}>
          <Icon d={BELL} size={18} />
          {t('common.open')}
        </button>
      ) : (
        <button type="button" class="m-btn m-btn-secondary m-btn-sm" onClick={onSubscribe}>
          <Icon d={BELL} size={18} />
          {t('add.subscribe')}
        </button>
      )}
      <button type="button" class="m-icon-btn" aria-expanded={open} aria-label={t('add.subscribeHint')} onClick={() => setOpen(!open)}>
        i
      </button>
      {open && <span class="m-grow m-small">{existing ? t('add.subscribed') : t('add.subscribeHint')}</span>}
    </div>
  );
}

/** What the person can fix on the site's screen after a failed search: the line to show, '' when nothing (a plain timeout). */
function fixKind(id: string): string {
  const h = getHealth(id);
  if (!h || h.state === 'ok') return '';
  if (h.state === 'login') return t('sources.state.login');
  if (isCloudflare(h.message)) return h.message || '';
  if (h.code === 'ipban') return ipBanNote(id);
  if (h.code === 'tls' || isTlsMessage(h.message)) return tlsText();
  return '';
}

/** One «Открыть настройки …» button per source: its site screen, or the list when the source has none. */
function FixLinks({ ids }: { ids: string[] }) {
  return (
    <div class="m-hint-links">
      {ids.map((id) => {
        const src = getSource(id);
        const site = !!src && (!!src.login || src.cloudflare === true);
        return (
          <button
            key={id}
            type="button"
            class="m-link"
            data-fix-source={id}
            onClick={() => navigate(site ? { name: 'sourceSite', id } : { name: 'sources' })}
          >
            {t('add.openSourceSettings', { name: sourceName(id) })}
          </button>
        );
      })}
    </div>
  );
}

const HASH = /^[0-9a-fA-F]{40}$/;

/** A pasted search is a magnet, a .torrent link, or an ordinary query. */
export function intakeKind(raw: string): 'magnet' | 'torrent' | null {
  const s = raw.trim();
  if (/^magnet:\?/i.test(s) || /^[0-9a-fA-F]{40}$/.test(s)) return 'magnet';
  if (/^https?:\/\/\S+\.torrent(?:$|\?)/i.test(s)) return 'torrent';
  return null;
}

/** Accepts a magnet, a bare 40-char info hash, or an http(s) .torrent link. */
export function normalizeLink(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (HASH.test(s)) return 'magnet:?xt=urn:btih:' + s;
  if (/^magnet:\?/i.test(s)) return s;
  if (/^https?:\/\/\S+\.torrent(?:$|\?\S*)/i.test(s)) return s;
  return null;
}

interface Prog {
  answered: number;
  total: number;
  pending: string[];
  failed: string[];
}

/**
 * The last search outlives the screen: going to «Источники поиска» (or another tab) and back shows the same
 * results, and a search still running keeps streaming into them.
 */
interface SearchMemo {
  query: string;
  /** The query of the search on screen and the filters it ran with (the «Подписаться» plate). */
  searched: string;
  searchedQuality: '' | '720' | '1080' | '2160';
  searchedSources: string[] | null;
  chosen: string[] | null;
  filters: SearchFilters;
  sort: SortKey;
  handle: SearchHandle | null;
  /** Row order on screen while results stream in. */
  order: string[];
  /** Same for «Похожие результаты»: new weak hits append, they do not jump the rows already shown. */
  similarOrder: string[];
  rowCat: Record<string, string>;
  /** Server the search ran on: another active server starts from scratch. */
  server: string | null;
  /** Rows being added: a request still running when the screen is left keeps its row busy on return. */
  busy: Map<string, RowBusy>;
  /** Checked seeds for this search. They survive leaving the screen, like the handle. */
  seedMeasures: SeedMeasure[] | null;
  /** The check in flight. Left running when the screen unmounts, cancelled with the search. */
  seedWatch: ReturnType<typeof watchSeedVerify> | null;
  /** Year, season and episode the previous query turned into chips. */
  parsedPrev: ParsedQuery | null;
}

function freshMemo(): SearchMemo {
  return { query: '', searched: '', searchedQuality: '', searchedSources: null, chosen: null, filters: loadSearchFilters(), sort: 'seeds', handle: null, order: [], similarOrder: [], rowCat: {}, server: null, busy: new Map(), seedMeasures: null, seedWatch: null, parsedPrev: null };
}

function rowsOf(m: SearchMemo): SourceResult[] | null {
  if (!m.handle) return null;
  const raw = m.handle.results();
  return m.seedMeasures ? applySeedRound(raw, m.seedMeasures, true) : raw;
}

let memo: SearchMemo = freshMemo();
let listener: ((h: SearchHandle) => void) | null = null;

/** Forgets the last search (tests, server change). */
export function resetAddSearch(): void {
  if (memo.seedWatch) memo.seedWatch.cancel();
  if (memo.handle) memo.handle.cancel();
  memo = freshMemo();
}

function progOf(h: SearchHandle): Prog {
  return { answered: h.answered().length, total: h.sourceIds.length, pending: h.pending(), failed: h.failed() };
}

/** Route entries whose ready query was taken (and searched) already: back to one keeps the person's own query. */
const takenEntries = new WeakSet<object>();

// the «Поиск» tab used last («Мои / Каталог / Источники»), for this run of the app
let lastScope: SearchScope = 'sources';
// the tab of each route entry: back from a title opened in «Каталог» comes back to «Каталог»
const entryScopes = new WeakMap<object, SearchScope>();

/** Tests: the next «Поиск» without a scope opens «Источники». */
export function resetSearchScope(): void {
  lastScope = 'sources';
}

const SCOPES: { id: SearchScope; code: string; label: () => string }[] = [
  { id: 'mine', code: 'P07.3', label: () => t('nav.searchMine') },
  { id: 'catalog', code: 'P07.4', label: () => t('nav.searchCatalog') },
  { id: 'sources', code: 'P07.5', label: () => t('nav.searchSources') },
];

export function Add({
  link,
  query: initialQuery,
  run,
  entry,
  scope: askedScope,
}: {
  link?: string;
  query?: string;
  run?: boolean;
  entry?: object;
  scope?: SearchScope;
}) {
  // the ready query of «Обзор» counts once per route entry (back from another screen remounts the same entry)
  const fresh = useRef<boolean | null>(null);
  if (fresh.current === null) fresh.current = !(entry && takenEntries.has(entry));
  // results of another server must not be added to this one
  const server = client.value ? client.value.baseUrl : null;
  if (memo.handle && memo.server !== server) resetAddSearch();
  const [value, setValue] = useState(link || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQueryState] = useState((fresh.current && initialQuery) || memo.query);
  const [chosen, setChosenState] = useState<string[] | null>(memo.chosen);
  const [filters, setFiltersState] = useState<SearchFilters>(memo.filters);
  const [sort, setSortState] = useState<SortKey>(memo.sort);
  // «Все / Фильмы / Сериалы / Аудиокниги»: kept while the app runs
  const [kindF, setKindState] = useState<KindFilter>(getKindFilter());
  const [rows, setRows] = useState<SourceResult[] | null>(rowsOf(memo));
  const [prog, setProg] = useState<Prog | null>(memo.handle ? progOf(memo.handle) : null);
  const [searching, setSearching] = useState(memo.handle ? memo.handle.pending().length > 0 : false);
  const [searchError, setSearchError] = useState('');
  const [sheet, setSheet] = useState<'sources' | 'sort' | 'filters' | null>(null);
  // sources register and switches change while this screen is open: re-read them
  const [srcTick, setSrcTick] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [rowCat, setRowCatState] = useState<Record<string, string>>(memo.rowCat);
  const [subSheet, setSubSheet] = useState(false);
  // collapsed to one link under the search; opened at once when the screen comes with a link
  const [magnetOpen, setMagnetOpen] = useState(!!link);
  const [fileError, setFileError] = useState('');
  const [fileBusy, setFileBusy] = useState(false);
  const [recent, setRecent] = useState<string[]>(() => loadRecentQueries());
  const [fieldOn, setFieldOn] = useState(false);
  const [clipHint, setClipHint] = useState<string | null>(null);
  const [tmdbFacts, setTmdbFacts] = useState<TmdbSeasonFacts | null>(null);
  // a link or a ready tracker query is for «Источники»; else the tab asked for, else the one used last
  // the route's fields choose only the first tab of the entry
  const [scope, setScopeState] = useState<SearchScope>(
    () => (STORE_BUILD ? 'mine' : (entry && entryScopes.get(entry)) || (link || run || initialQuery ? 'sources' : askedScope || lastScope)),
  );
  const setScope = (v: SearchScope) => {
    // in the store build this screen searches the user's own server only: the other tabs are neither opened nor remembered
    if (STORE_BUILD && v !== 'mine') return;
    lastScope = v;
    if (entry) entryScopes.set(entry, v);
    setScopeState(v);
  };
  useEffect(() => {
    lastScope = scope;
    if (entry) entryScopes.set(entry, scope);
  }, []);
  useEffect(() => {
    if (scope !== 'sources' || magnetOpen) return;
    let alive = true;
    const read = () => {
      void readClipboardText().then((text) => {
        if (alive) setClipHint(magnetInClipboard(text));
      });
    };
    read();
    window.addEventListener('focus', read);
    document.addEventListener('visibilitychange', read);
    return () => {
      alive = false;
      window.removeEventListener('focus', read);
      document.removeEventListener('visibilitychange', read);
    };
  }, [scope, magnetOpen]);
  void monitorVersion.value;
  const [pending, setPending] = useState<Record<string, RowBusy>>(() => Object.fromEntries(memo.busy));
  const [alive] = useState({ v: true });
  const pendingRef = useRef<Map<string, RowBusy>>(memo.busy);
  const launch = useTvLaunch();
  const fileRef = useRef<HTMLInputElement>(null);
  const onTorrentFile = async (file: File) => {
    const c = client.value;
    if (!c) {
      setFileError(t('errors.noServerSelected'));
      return;
    }
    setFileError('');
    setFileBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const added = await c.add({ link: stashFile(bytes), title: file.name, category: '' });
      void rememberAdded(c, added, file.name);
    } catch (e) {
      if (alive.v) setFileError(errorMessage(e));
    } finally {
      if (alive.v) setFileBusy(false);
    }
  };
  const tv = activeTv.value;

  const setQuery = (v: string) => {
    memo.query = v;
    setQueryState(v);
    const kind = intakeKind(v);
    if (kind === 'magnet' || kind === 'torrent') {
      const next = normalizeLink(v);
      if (next) {
        setValue(next);
        setMagnetOpen(true);
        setScope('sources');
      }
    }
  };
  const setChosen = (v: string[] | null) => {
    memo.chosen = v;
    setChosenState(v);
  };
  // a new filter or sort re-sorts everything at once
  const setFilters = (v: SearchFilters) => {
    memo.filters = v;
    memo.order = [];
    memo.similarOrder = [];
    const parsed = memo.parsedPrev || { raw: '', title: '', year: 0, season: 0, episode: 0 };
    saveSearchFilters(filtersForStorage(v, parsed));
    setFiltersState(v);
  };
  const setSort = (v: SortKey) => {
    memo.sort = v;
    memo.order = [];
    memo.similarOrder = [];
    setSortState(v);
  };
  const setKind = (v: KindFilter) => {
    setKindFilter(v);
    memo.order = [];
    memo.similarOrder = [];
    setKindState(v);
  };
  const setRowCat = (v: Record<string, string>) => {
    memo.rowCat = v;
    setRowCatState(v);
  };

  const sync = (h: SearchHandle) => {
    if (!alive.v || memo.handle !== h) return;
    setRows(rowsOf(memo));
    if (memo.seedWatch) memo.seedWatch.notify();
    setProg(progOf(h));
    setSearching(h.pending().length > 0);
  };

  useEffect(() => {
    listener = sync;
    if (memo.handle) sync(memo.handle);
    const bump = () => setSrcTick((n) => n + 1);
    const offSources = onSourcesChange(bump);
    const offPrefs = onSourcePrefsChange(bump);
    return () => {
      alive.v = false;
      // The search and its seed check stay in memo. Cancelling here would drop a check that finishes while the screen is gone.
      if (listener === sync) listener = null;
      offSources();
      offPrefs();
    };
  }, []);
  useEffect(() => {
    if (link) {
      changeValue(link);
      setMagnetOpen(true);
      setScope('sources');
    }
  }, [link]);

  // replacing a link by a different one forgets the category picked for the previous one
  // (a pick made before any link was typed stays)
  const changeValue = (v: string) => {
    const prev = normalizeLink(value);
    if (prev && normalizeLink(v) !== prev) setPicked(null);
    setValue(v);
  };

  const magnetCategory = picked !== null ? picked : guessCategory(magnetName(value));
  const linkEntered = normalizeLink(value) !== null;
  const categoryOfRow = (r: SourceResult) => {
    const v = rowCat[resultKey(r)];
    if (v !== undefined) return v;
    if (releaseKind(r).kind === 'audiobook') return 'audiobook';
    return guessCategory(r.Title);
  };

  const addLink = async (l: string): Promise<string | null> => {
    const c = client.value;
    if (!c) {
      setError(t('errors.noServerSelected'));
      return null;
    }
    const added = await c.add({ link: l, title: magnetName(l) || undefined, category: magnetCategory });
    void rememberAdded(c, added, magnetName(l));
    afterAdd(c, added, picked !== null, magnetCategory);
    noteAlreadyHave(added.hash, added.title || magnetName(l), magnetCategory);
    return added.hash;
  };

  const onAdd = async () => {
    const l = normalizeLink(value);
    if (!l) {
      setError(t('add.badLink'));
      return;
    }
    setError('');
    setBusy(true);
    try {
      const hash = await addLink(l);
      if (hash && alive.v) {
        showToast(t('common.added'));
        setPicked(null);
        navigate(magnetCategory === 'audiobook' ? { name: 'audiobook', hash } : { name: 'torrent', hash });
      }
    } catch (e) {
      if (alive.v) setError(errorMessage(e));
    } finally {
      if (alive.v) setBusy(false);
    }
  };

  // sources of this search: the chip, else those switched on. A chip of ids that no longer exist
  // falls back to the switched-on sources, so the count cannot stick at 0 while they are on.
  // An empty chip (the person cleared it) stays empty. srcTick re-reads the registry.
  void srcTick;
  const all = allSources();
  const enabledIds = enabledSources(all).map((s) => s.id);
  const resolved = sourcesForSearch(all, chosen, { fallback: true });
  const selected = resolved.map((s) => s.id);
  const allChosen =
    chosen === null ||
    (enabledIds.length > 0 && selected.length === enabledIds.length && enabledIds.every((id) => selected.indexOf(id) >= 0));
  const sourcesLabel = allChosen ? t('add.sourcesAll', { n: enabledIds.length }) : t('add.sourcesSome', { n: selected.length });

  const onSearch = (e?: Event) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    // the keyboard goes away: the results are what to look at now
    const focused = document.activeElement as HTMLElement | null;
    if (focused && focused.tagName === 'INPUT') focused.blur();
    // «Мои» and «Каталог» follow the field as it is typed: Enter only hides the keyboard
    if (scope === 'sources') runSearch(q, {});
  };
  // «Мои» / «Каталог» → «Источники» with the same words
  const toSources = (q: string) => {
    setScope('sources');
    if (q.trim()) runSearch(q.trim(), {});
  };

  // asked: the sites whose visible Cloudflare check this search (and its retries) has already opened
  const runSearch = (q: string, asked: CheckedHosts, kind: KindFilter = getKindFilter(), hint?: RecallHint | null) => {
    // the store build searches the user's own server only: no tracker query leaves the phone, whatever asked for
    // it (the «Найти раздачи» of a missing season arrives with run:true, recent chips and the kind filter too)
    if (STORE_BUILD) return;
    if (memo.handle) memo.handle.cancel();
    if (memo.seedWatch) memo.seedWatch.cancel();
    memo.seedWatch = null;
    memo.seedMeasures = null;
    setSearchError('');
    // callbacks come asynchronously, after `h` is assigned; they reach whichever Add screen is open
    const notify = () => {
      if (listener) listener(h);
    };
    const ctx = phoneSourceContext();
    const mode = searchModeForKind(kind);
    if (mode) ctx.searchMode = mode;
    // live list, not the ids from the render that opened the screen
    const ids = sourcesForSearch(allSources(), memo.chosen, { fallback: true }).map((s) => s.id);
    setRecent(rememberQuery(q));
    const parsed = parseSearchQuery(q);
    const nextFilters = applyParsedFilters(memo.filters, parsed, memo.parsedPrev);
    memo.parsedPrev = parsed;
    memo.filters = nextFilters;
    memo.order = [];
    memo.similarOrder = [];
    setFiltersState(nextFilters);
    // The chips from this query stay for this search only. The sheet's own choices are what gets saved.
    saveSearchFilters(filtersForStorage(nextFilters, parsed));
    const h: SearchHandle = searchRecall(q, {
      hint: hint || null,
      ctx,
      sources: ids,
      onResult: notify,
      onDone: (id, err) => {
        notify();
        // a site behind Cloudflare wants a person: the sheet opens, the search runs again once it is passed
        if (err) onSearchFailure(id, err, asked, () => {
          if (memo.handle === h) runSearch(q, asked, kind);
        });
      },
    });
    memo.handle = h;
    memo.searched = q;
    memo.searchedQuality = subQualityOf(nextFilters);
    memo.searchedSources = allChosen ? null : selected;
    memo.server = server;
    memo.order = [];
    memo.similarOrder = [];
    memo.seedWatch = watchSeedVerify({
      query: q,
      ctx,
      getRows: () => h.results(),
      getPending: () => searchPending(h),
      onApply: (list) => {
        memo.seedMeasures = list;
        if (memo.handle === h && listener) listener(h);
      },
    });
    sync(h);
  };

  // arriving from «Обзор» with a ready query: the field is filled and the search starts, once per route entry
  useEffect(() => {
    const q = (initialQuery || '').trim();
    if (!q || !fresh.current) return;
    if (entry) takenEntries.add(entry);
    memo.query = initialQuery || '';
    if (run) {
      // a sheet may have just stored a resolution; the memo still has the previous visit
      memo.filters = loadSearchFilters();
      setFiltersState(memo.filters);
      runSearch(q, {});
    }
  }, []);
  // a search that ran while the registry was empty stays at 0 until sources exist again
  useEffect(() => {
    const q = memo.searched.trim();
    if (scope !== 'sources' || !q || !memo.handle || memo.handle.sourceIds.length > 0) return;
    if (!sourcesForSearch(allSources(), memo.chosen, { fallback: true }).length) return;
    runSearch(q, {});
  }, [srcTick, chosen, scope]);

  const toggleChosen = (id: string) => {
    const next = selected.indexOf(id) >= 0 ? selected.filter((x) => x !== id) : selected.concat([id]);
    setChosen(all.map((s) => s.id).filter((x) => next.indexOf(x) >= 0));
  };

  const markRow = (key: string, state: RowBusy | null) => {
    if (state) pendingRef.current.set(key, state);
    else pendingRef.current.delete(key);
    if (alive.v) setPending(Object.fromEntries(pendingRef.current));
  };

  // 'tv': add and play on the TV; 'phone': add and play here (one file), else the torrent screen to choose
  const addResult = async (r: SourceResult, watch: false | 'tv' | 'phone') => {
    protectWarm((r.hash || r.Hash || '').toLowerCase());
    protectWarmLink(r.Magnet || r.Link || r.Hash || '');
    const key = resultKey(r);
    if (pendingRef.current.has(key)) return;
    if (watch === 'tv' && !tv) {
      navigate({ name: 'tv' });
      return;
    }
    const c = client.value;
    if (!c) {
      setSearchError(t('errors.noServerSelected'));
      return;
    }
    setSearchError('');
    try {
      const hash = await addSearchResult(r, categoryOfRow(r), {
        onStep: (s) => markRow(key, s),
        alive: () => alive.v,
        picked: rowCat[key] !== undefined,
      });
      if (!hash || !alive.v) return;
      if (!watch) {
        showToast(t('notify.added'));
        return;
      }
      if (watch === 'phone') {
        // The category picked in «Подробнее» wins, including a book the title did not look like.
        if (categoryOfRow(r) === 'audiobook') {
          navigate({ name: 'audiobook', hash });
          return;
        }
        markRow(key, 'add');
        await watchAddedOnPhone(c, hash);
        return;
      }
      await launch.start({
        hash,
        label: r.Title,
        onError: setSearchError,
        onLaunched: (name) => showToast(t('add.launchedOn', { name })),
      });
    } catch (err) {
      if (alive.v) setSearchError(errorMessage(err));
    } finally {
      markRow(key, null);
    }
  };

  // while sources still answer, rows on screen keep their places (no row moves under the finger);
  // the full sort comes when the search ends
  // a release of unknown kind shows only under «Все»
  const recallQs = memo.handle && memo.handle.queries ? memo.handle.queries() : [memo.searched];
  const parts = rows ? splitByQueries(rows, recallQs.length ? recallQs : [memo.searched]) : { hits: [] as SourceResult[], similar: [] as SourceResult[] };
  const yearParts = partitionByYear(parts.hits, filters.year);
  const matching = applyFilters(yearParts.match, filters);
  const filtered = filterByKind(matching, kindF);
  const similarFiltered = filterByKind(applyFilters(yearParts.other.concat(parts.similar), filters), kindF);
  const similarOrdered = searching ? stableOrder(memo.similarOrder, similarFiltered, sort) : sortResults(similarFiltered, sort);
  const similarVisible = sinkUnknownSeasons(similarOrdered, filters.season, filters.specials);
  memo.similarOrder = similarVisible.map(resultKey);
  // nothing of the chosen kind, though the search found something: say so, not «Ничего не найдено»
  const kindEmpty = kindF !== 'all' && matching.length > 0;
  // the search settled and not one source answered (no network, or every site down)
  const noSourceAnswered = !searching && !!prog && prog.total > 0 && prog.answered === 0 && prog.pending.length === 0;
  const rankKind = typeof __DESKTOP__ !== 'undefined' && __DESKTOP__ ? 'tv' : 'phone';
  const rankCtx = { device: deviceCaps(rankKind), speedBps: lastLinkSpeed(), now: Date.now() };
  const ordered = searching ? stableOrder(memo.order, filtered, sort) : orderSearch(filtered, sort, memo.searched, Date.now(), recallQs);
  // unknown seasons stay in the count, under the releases of the chosen season
  const visible = sinkUnknownSeasons(ordered, filters.season, filters.specials);
  memo.order = visible.map(resultKey);
  const seasonTitles = parts.hits.concat(parts.similar).map((r) => r.Title);
  const seasons = filterSeasonChips(seasonTitles, tmdbFacts);
  const showSeries = seasons.length > 0 || titlesNameSeason(seasonTitles);
  const searchedNow = memo.searched;
  const [shows, setShows] = useState<{ q: string; map: { [title: string]: ShowHit } }>({ q: '', map: {} });
  const askedShow = useRef<{ q: string; titles: { [title: string]: boolean } }>({ q: '', titles: {} });
  const showMap = shows.q === searchedNow ? shows.map : {};
  // one show lookup per name, asked with the year the indexer reported for that row: a work named by a number
  // («1917 (2019)») would otherwise be looked up by a year read out of its own name
  const showYears: { [title: string]: number } = {};
  const showList: string[] = [];
  const collectShow = (r: { Title?: string; year?: number }): void => {
    const title = r.Title || '';
    if (!title || showYears[title] !== undefined) return;
    showYears[title] = r.year || 0;
    showList.push(title);
  };
  visible.forEach(collectShow);
  similarVisible.forEach(collectShow);
  const showTitles = showList.join('\n');
  useEffect(() => {
    if (askedShow.current.q !== searchedNow) askedShow.current = { q: searchedNow, titles: {} };
    const stops: (() => void)[] = [];
    showTitles.split('\n').forEach((title) => {
      if (!title || askedShow.current.titles[title]) return;
      askedShow.current.titles[title] = true;
      stops.push(requestShow(title, (hit) => {
        if (!hit || !hit.id) return;
        setShows((cur) => {
          const map = cur.q === searchedNow ? cur.map : {};
          if (map[title]) return cur.q === searchedNow ? cur : { q: searchedNow, map };
          const next: { [k: string]: ShowHit } = { ...map };
          next[title] = hit;
          return { q: searchedNow, map: next };
        });
      }, showYears[title] || 0));
    });
    return () => {
      stops.forEach((stop) => stop());
      // a later result list asks again; the lookup cache keeps the job that is already running
      if (askedShow.current.q === searchedNow) {
        showTitles.split('\n').forEach((title) => {
          delete askedShow.current.titles[title];
        });
      }
    };
  }, [searchedNow, showTitles]);
  useEffect(() => {
    const q = searchedNow.trim();
    setTmdbFacts(null);
    if (!q) return;
    let stop = false;
    phoneCatalog()
      .then((c) => c.search(catalogQuery(q), 1).then((res) => ({ c, res })))
      .then(({ c, res }) => {
        if (stop) return null;
        const tv = uniqueSeries(q, res.items || []);
        return tv ? c.card('tv', tv.id) : null;
      })
      .then((card) => {
        if (stop || !card) return;
        const facts = tmdbSeasonFacts(card);
        if (facts) setTmdbFacts(facts);
      })
      .catch(() => undefined);
    return () => { stop = true; };
  }, [searchedNow]);
  const nFilters = activeFilterCount(filters);
  const blocked = prog ? prog.failed.filter((id) => isCloudflare((getHealth(id) || { message: '' }).message)) : [];
  // a site that showed its code page: its own message («torrent.by просит ввести проверочный код»)
  const banned = prog ? prog.failed.map(ipBanNote).filter((x) => !!x) : [];
  // sign-in lost or a certificate problem: no card of their own before, the person fixes them on the site's screen too
  const others = prog ? prog.failed.filter((id) => !blocked.includes(id) && !ipBanNote(id) && fixKind(id) !== '') : [];
  const bannedIds = prog ? prog.failed.filter((id) => !!ipBanNote(id)) : [];
  const sortLabel = sortLabels().filter((s) => s.key === sort)[0].label;
  const pick = visible.length ? pickDefaultSource(visible, memo.searched, rankCtx) : null;
  const pickKey = pick ? resultKey(pick.row) : '';
  useEffect(() => {
    noteAlternatePool(visible.map((r) => ({ hash: (r.hash || r.Hash || '').toLowerCase(), title: r.Title || '' })));
  }, [pickKey, visible.length, searching]);
  useEffect(() => {
    const r = pick ? pick.row : null;
    const c = client.value;
    if (!r || searching || !c) return undefined;
    const hash = (r.hash || r.Hash || '').toLowerCase();
    const link = r.Magnet || r.Link || hash;
    if (!hash && !link) return undefined;
    let stop = (): void => undefined;
    const timer = setTimeout(() => {
      stop = startWarm(asWarm(c), { hash: hash, link: link }, shouldPrebuffer(connectionMetered(), settings.value.prebufferOnMetered));
    }, 700);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [searching, pickKey]);
  const renderResults = (list: SourceResult[]) =>
    groupSameTitles(list, showMap).map((g) => {
      const many = g.rows.length > 1;
      const cards = g.rows.map((r) => {
        const k = resultKey(r);
        return (
          <ResultCard
            key={k}
            r={r}
            nested={many}
            poster={g.poster}
            category={categoryOfRow(r)}
            busy={pending[k]}
            flag={k === pickKey && pick ? pick.badge : undefined}
            mark={filters.episode && episodeRole(r.Title, filters.season, filters.episode) === 'pack' ? t('search.seasonPack') : undefined}
            highlight={k === pickKey}
            onCategory={(id) => setRowCat({ ...memo.rowCat, [k]: id })}
            onAdd={() => void addResult(r, false)}
            onWatch={() => void addResult(r, 'tv')}
            onPhone={() => void addResult(r, 'phone')}
            seedCode="P07.6"
            round
          />
        );
      });
      return (
        <div class={many ? 'm-result-group' : ''} key={g.key}>
          {many && <div class="m-result-group-title">{g.label}</div>}
          {cards}
        </div>
      );
    });

  // Adding one's own link or file is not a tracker search: the store build needs these controls, but they used to
  // live inside the «Источники» block. Extracted so both branches render the same markup in the same order.
  const intake = (
    <>
      {/* the magnet: a secondary button under the chips; the field opens in place (a shared link opens it at once) */}
      {magnetOpen ? (
        <div class="m-add-magnet" data-magnet-block>
          <div class="m-add-row" data-magnet-row>
            <TextField
              class="m-input m-lib-search"
              aria-label={t('add.magnetLabel')}
              placeholder={t('add.magnetLabel')}
              value={value}
              onInput={(e) => changeValue((e.target as HTMLInputElement).value)}
            />
            <button type="button" class="m-btn m-btn-primary m-btn-sm" disabled={busy} onClick={onAdd}>
              {t('common.add')}
            </button>
          </div>
          {/* the category matters only for a link about to be added: the chips come once one is entered */}
          {linkEntered && (
            <div class="m-chips" role="group" aria-label={t('add.category')} data-magnet-category style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <span class="m-muted m-small">{t('add.category') + ':'}</span>
              {addCategories().map((c) => (
                <button
                  key={c.id}
                  type="button"
                  class={'m-chip' + (magnetCategory === c.id ? ' on' : '')}
                  aria-pressed={magnetCategory === c.id}
                  onClick={() => setPicked(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
          {error && <div class="m-error">{error}</div>}
          <div class="m-muted m-small">{t('add.magnetHint')}</div>
        </div>
      ) : (
        <div class="m-chips m-add-actions">
          <button type="button" class="m-chip m-add-action tm" data-code="P07.2" data-magnet-open onClick={() => setMagnetOpen(true)}>
            <Icon d={ICONS.magnet} size={16} />
            {t('add.magnetBtn')}
          </button>
          <button type="button" class="m-chip m-add-action" data-torrent-open disabled={fileBusy} onClick={() => fileRef.current && fileRef.current.click()}>
            <Icon d={ICONS.torrent} size={16} />
            {t('add.torrentBtn')}
          </button>
          <input ref={fileRef} type="file" accept=".torrent,application/x-bittorrent" hidden aria-label={t('add.openTorrent')} onChange={(e) => {
            const f = (e.target as HTMLInputElement).files && (e.target as HTMLInputElement).files![0];
            if (f) void onTorrentFile(f);
          }} />
        </div>
      )}
      {fileError && <div class="m-error" data-file-error>{fileError}</div>}
    </>
  );

  return (
    <div class="m-screen" data-route="add">
      <ScreenHeader title={t('nav.search')}>
        <TvChip />
      </ScreenHeader>
      {/* one search: the field is shared by the three tabs; the store build has the local one only */}
      {!STORE_BUILD && (
      <div class="m-seg m-search-scopes" role="tablist" aria-label={t('nav.searchScopes')}>
        {SCOPES.map((o) => (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={scope === o.id}
            class={'m-seg-btn tm' + (scope === o.id ? ' on' : '')}
            data-code={o.code}
            data-scope={o.id}
            onClick={() => setScope(o.id)}
          >
            {o.label()}
          </button>
        ))}
      </div>
      )}
      <div
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (next && (e.currentTarget as HTMLElement).contains(next)) return;
          setFieldOn(false);
        }}
      >
      <form class="m-add-row" onSubmit={onSearch}>
        <TextField
          class="m-input m-lib-search"
          type="search"
          aria-label={scope === 'sources' ? t('add.searchBySources') : scope === 'catalog' ? t('discover.searchLabel') : t('catalog.searchPlaceholder')}
          placeholder={t('nav.searchPlaceholder')}
          enterkeyhint="search"
          value={query}
          onFocus={() => setFieldOn(true)}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
        <button type="submit" class="m-btn m-btn-secondary m-btn-sm tm" data-code="P07.1" aria-label={t('add.go')}>
          <Icon d={SEARCH} size={18} />
        </button>
      </form>
      {scope === 'mine' && (
        <SearchMine
          query={query}
          onCatalog={STORE_BUILD ? undefined : () => setScope('catalog')}
          onSources={STORE_BUILD ? undefined : () => toSources(query)}
        />
      )}
      {scope === 'catalog' && <CatalogResults text={query} onTrackers={toSources} />}
      {scope === 'sources' && fieldOn && query.trim().length >= 2 && (
        <SearchSuggest query={query} onPick={(item: CatalogTitle) => {
          const title = (item.title || '').trim();
          const next = item.year ? title + ' ' + item.year : title;
          const hint: RecallHint = { title: item.title, original: item.original || '', year: item.year || 0 };
          setFieldOn(false);
          setQuery(next);
          runSearch(next, {}, getKindFilter(), hint);
        }} />
      )}
      </div>
      {scope === 'sources' && (
      <>
      <div class="m-chips m-add-chips">
        <button type="button" class={'m-chip' + (allChosen ? ' on' : '')} aria-haspopup="dialog" onClick={() => setSheet('sources')}>
          {sourcesLabel}
        </button>
        <button type="button" class={'m-chip' + (nFilters ? ' on' : '')} aria-haspopup="dialog" onClick={() => setSheet('filters')}>
          {nFilters ? t('filters.title') + ' · ' + nFilters : t('filters.title')}
        </button>
        {filterChipList(filters).map((c) => (
          <button
            key={c.key}
            type="button"
            class="m-chip on"
            data-filter-chip={c.key}
            aria-label={t('search.dropChip', { name: c.label })}
            onClick={() => setFilters(clearFilterChip(filters, c.key))}
          >
            {c.label}
          </button>
        ))}
        <button type="button" class="m-chip" aria-haspopup="dialog" onClick={() => setSheet('sort')}>
          {sortLabel + ' ▾'}
        </button>
      </div>
      {intake}
      {clipHint && !magnetOpen && (
        <button type="button" class="m-btn m-btn-secondary" data-clip-magnet onClick={() => { setValue(clipHint); setMagnetOpen(true); }}>
          {t('add.clipMagnet')}
        </button>
      )}
      {(!rows || rows.length === 0) && !searching && recent.length > 0 && (
        <div class="m-chips" data-recent>
          <span class="m-muted m-small">{t('add.recent')}</span>
          {recent.map((q) => (
            <button key={q} type="button" class="m-chip" onClick={() => { setQuery(q); runSearch(q, {}); }}>{q}</button>
          ))}
        </div>
      )}
      {memo.handle && memo.searched && online.value && !noSourceAnswered && (
        <SubscribePlate query={memo.searched} onSubscribe={() => setSubSheet(true)} />
      )}
      {prog && prog.total === 0 && <div class="m-muted">{t('add.noneSelected')}</div>}
      {prog && prog.total > 0 && (
        <div class="m-muted m-small" role="status" data-search-progress>
          {progressText({
            found: visible.length,
            answered: prog.answered,
            total: prog.total,
            pending: prog.pending.map(sourceName),
            failed: prog.failed.map(sourceName),
          })}
        </div>
      )}
      {blocked.length > 0 && (
        <div class="m-hint-warn" data-hint="jackett">
          {blocked.map((id) => sourceName(id) + ': ' + (getHealth(id) || { message: '' }).message).join('; ')}
          <div>{t('add.fixHint')}</div>
          <FixLinks ids={blocked} />
        </div>
      )}
      {banned.length > 0 && (
        <div class="m-hint-warn" data-hint="ipban">
          {banned.join('; ')}
          <FixLinks ids={bannedIds} />
        </div>
      )}
      {others.length > 0 && (
        <div class="m-hint-warn" data-hint="fix">
          {others.map((id) => sourceName(id) + ': ' + fixKind(id)).join('; ')}
          <FixLinks ids={others} />
        </div>
      )}
      {searchError && <LaunchError message={searchError} />}
      {rows && (
        <div class="m-seg m-search-kinds m-scroll-x" role="group" aria-label={t('search.kind.filterLabel')} data-kind-filter="">
          {kindFilterOptions().map((o) => (
            <button
              key={o.id}
              type="button"
              class={'m-seg-btn' + (kindF === o.id ? ' on' : '')}
              aria-pressed={kindF === o.id}
              onClick={() => {
                const prev = kindF;
                setKind(o.id);
                // «Аудиокниги» changes the indexer query, so the search runs again; films and series only filter
                if (prev !== o.id && (prev === 'audiobook' || o.id === 'audiobook') && memo.searched) runSearch(memo.searched, {}, o.id);
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      {!searching && prog && prog.total > 0 && visible.length === 0 && (
        <div class="m-muted" data-empty={noSourceAnswered ? 'noanswer' : kindEmpty ? 'kind' : 'all'}>
          {/* no source answered: not «Ничего не найдено», which reads as an empty result */}
          {noSourceAnswered
            ? online.value
              ? t('torrent.better.noAnswer')
              : t('common.offlineTitle') + '. ' + t('common.offlineText')
            : kindEmpty
              ? t('search.kind.none')
              : t('catalog.nothingFound')}
          {!noSourceAnswered && !kindEmpty && (filters.year > 0 || qualityFiltered(filters) || voiceFiltered(filters)) && (
            <div class="m-chips" data-relax="">
              {filters.year > 0 && (
                <button type="button" class="m-chip" data-relax="year" onClick={() => setFilters(relaxFilters(filters, 'year'))}>{t('search.dropYear')}</button>
              )}
              {qualityFiltered(filters) && (
                <button type="button" class="m-chip" data-relax="quality" onClick={() => setFilters(relaxFilters(filters, 'quality'))}>{t('search.dropQuality')}</button>
              )}
              {voiceFiltered(filters) && (
                <button type="button" class="m-chip" data-relax="voice" onClick={() => setFilters(relaxFilters(filters, 'voice'))}>{t('search.dropVoice')}</button>
              )}
            </div>
          )}
        </div>
      )}
      <div class="m-results">
        {renderResults(visible)}
      </div>
      {similarVisible.length > 0 && (
        <details class="m-similar" data-similar="">
          <summary class="m-similar-sum tm" data-code="P07.7">{t('search.similar', { n: similarVisible.length })}</summary>
          <div class="m-results">
            {renderResults(similarVisible)}
          </div>
        </details>
      )}
      </>
      )}
      {/* the store build never opens the «Источники» block, so its own-file controls come here */}
      {STORE_BUILD && intake}
      {sheet === 'sources' && (
        <Sheet label={t('add.sourcesSheet')} testId="PD33" onClose={() => setSheet(null)}>
          <div class="m-sheet-title">{t('add.sourcesSheet')}</div>
          {all.map((s) => {
            const on = selected.indexOf(s.id) >= 0;
            return (
              <button key={s.id} type="button" role="checkbox" aria-checked={on} class="m-opt" onClick={() => toggleChosen(s.id)}>
                <span class="m-opt-name m-grow">{s.name}</span>
                {on && <Icon d={CHECK} size={20} />}
              </button>
            );
          })}
          <button
            type="button"
            class="m-link"
            onClick={() => {
              setSheet(null);
              navigate({ name: 'sources' });
            }}
          >
            {t('tvSettings.sources')}
          </button>
        </Sheet>
      )}
      {sheet === 'filters' && (
        <FiltersSheet value={filters} seasons={seasons} showSeries={showSeries} count={filtered.length} onChange={setFilters} onClose={() => setSheet(null)} />
      )}
      {sheet === 'sort' && (
        <Sheet label={t('add.sort')} testId="PD34" onClose={() => setSheet(null)}>
          <div class="m-sheet-title">{t('add.sort')}</div>
          {sortLabels().map((s) => (
            <button
              key={s.key}
              type="button"
              role="radio"
              aria-checked={sort === s.key}
              class="m-opt"
              onClick={() => {
                setSort(s.key);
                setSheet(null);
              }}
            >
              <span class="m-opt-name m-grow">{s.label}</span>
              {sort === s.key && <Icon d={CHECK} size={20} />}
            </button>
          ))}
        </Sheet>
      )}
      {subSheet && (
        <SubSheet
          initial={{ query: memo.searched, quality: memo.searchedQuality, sources: memo.searchedSources, notify: true }}
          onClose={() => setSubSheet(false)}
        />
      )}
      {launch.sheet}
    </div>
  );
}
