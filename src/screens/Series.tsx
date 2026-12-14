// «Мои» → a series on the TV: the TMDB hero (backdrop, poster, series title, «Сезон N», status pill,
// year · rating · genres, overview), «Смотреть SxxEyy» / «Раздачи · N» / «Следить за сериями», a row of season
// chips (focusing one shows it; with TMDB every season of the show: released ones the library lacks are dashed
// «+ Сезон N» with «Найти раздачи», seasons still to come are dashed with their date) and «Серии»: each episode is
// two lines (a number badge, the title up to two lines, then the length and the status). Announced episodes not out
// yet are dashed muted rows the focus skips («4 Пирамида», «выйдет 8 окт.»). Without TMDB (no key, offline, no match)
// the library's poster and title stay and the episodes keep their file names.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getCurrentFocusKey, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { client } from '../store/servers';
import { torrents } from '../store/library';
import {
  continueWatching,
  getLocalProgress,
  isWatched,
  markWatched,
  progressRatio,
  progressVersion,
  refreshViewed,
  resumePosition,
  serverViewed,
} from '../store/progress';
import type { Torrent } from '../api/types';
import { posterUrlFor, torrentQuery, type CatalogCard, type Episode } from '../catalog/tmdb';
import { lang, t, tp, fmtNumber, fmtDuration, fmtSize } from '../i18n';
import { findGroup, groupLabel, NO_SEASON, onlyThisSeason, seasonMembers, seasonsOf, type SeriesGroup } from '../lib/seriesGroups';
import { carryWatch, forgetRemoved, pickKeeper } from '../store/releaseCarry';
import { cachedSeriesMatch, matchSeries } from '../lib/seriesMatch';
import { airDateText, isoDay, seriesPill, upcomingSeasons, type Upcoming } from '../lib/seriesStatus';
import { cleanFileName, comingEpisodes, seasonEpisodes, showOf, type ShowInfo } from '../lib/episodeNames';
import { baseName, naturalCompare, parseEpisode, playableFiles, stripExt, type TorrentFile } from '../lib/episodes';
import { externalNoteText } from '../lib/externalNote';
import { libraryTitle } from '../lib/libraryView';
import { seriesTitle } from '../lib/cleanNames';
import { STORE_BUILD } from '../storeMode';
import { buildTorrentQueue } from '../player/queue';
import { currentRoute, goBack, navigate, type Route } from '../ui/nav';
import { FocusGroup, Focusable, Button, ProgressBar } from '../ui/components';
import { Icon, KeyDot } from '../ui/icons';
import { arrowUpToAbove, restoreFocus, scrollScreenToTop, scrollToShow } from '../ui/focus';
import { choose, chooseOrDelete, confirmDialog } from '../ui/dialog';
import { toast } from '../ui/toast';
import { useKeys } from '../ui/keys';
import { BetterDialog, canUpgrade } from '../ui/BetterDialog';
import { isDeadRelease, useLiveSwarm } from '../lib/swarmWatch';
import { tvGlyphs } from '../ui/tvText';
import { seasonChipSub, type SeasonChipSub } from '../lib/seasonChip';
import { joinMeta, knownSwarmText } from '../lib/torrentStatus';
import { qualityOrUnknown } from '../monitor/upgradeText';
import { displayTitle } from '../lib/torrentName';
import { Poster } from './library/Poster';
import { loadWatch, saveWatch } from '../store/journal';
import { watchesNewEpisodes } from '../lib/journal';
import { phoneLink } from '../phone/phoneStore';
import { errorMessage } from '../api/http';
import { SeriesPill } from './library/SeriesTile';
import { CastRow } from '../ui/CastRow';
import { ComingRows, revealComing } from '../ui/ComingRows';
import { useSeriesDub } from '../ui/seriesDub';
import { CachedImg } from '../ui/CachedImg';

// the chosen season of each open series screen (its route entry): kept while the player or a torrent is on top
const chosenSeason = new WeakMap<Route, number>();

interface FileRow {
  tor: Torrent;
  file: TorrentFile;
  episode: number | null;
  code: string;
}

const pad = (n: number) => (n < 10 ? '0' : '') + n;

/** «S03E04» (or «E04» without a season); '' when the file has no episode number. */
function episodeCode(season: number | null, episode: number | null): string {
  if (episode === null) return '';
  return (season !== null && season !== NO_SEASON ? 'S' + pad(season) : '') + 'E' + pad(episode);
}

/** The episodes TMDB lists for a season: the card's count, or the loaded season's episodes when they are more; 0 unknown. */
export function tmdbEpisodeCount(card: CatalogCard | null, season: number, eps: { [n: number]: Episode } | null): number {
  const s = card ? card.seasons.filter((x) => x.number === season)[0] : undefined;
  const listed = eps ? Object.keys(eps).length : 0;
  return Math.max(s ? s.episodes : 0, listed);
}

/** The playable files of one season across its torrents, by episode. */
function seasonRows(g: SeriesGroup, season: number): FileRow[] {
  const c = client.value!;
  const out: FileRow[] = [];
  seasonMembers(g, season).forEach((m) => {
    const pack = seasonsOf(m).length > 1;
    playableFiles(c.files(m)).forEach((f) => {
      const e = parseEpisode(f.path);
      if (season !== NO_SEASON) {
        // a file of another season of a pack; a pack's file with no season cannot be placed
        if (e.season !== null ? e.season !== season : pack) return;
      }
      const s = season !== NO_SEASON ? season : e.season;
      out.push({ tor: m, file: f, episode: e.episode, code: episodeCode(s, e.episode) });
    });
  });
  return dedupe(out).sort((a, b) => {
    if (a.episode !== b.episode) {
      if (a.episode === null) return 1;
      if (b.episode === null) return -1;
      return a.episode - b.episode;
    }
    return naturalCompare(a.file.path, b.file.path);
  });
}

const hasProgress = (r: FileRow) => isWatched(r.tor.hash, r.file.id) || resumePosition(r.tor.hash, r.file.id) > 0;

/**
 * One row per episode when several torrents hold the same season: the copy with progress (watched or started) wins,
 * else the newest torrent's. Files without an episode number all stay.
 */
function dedupe(rows: FileRow[]): FileRow[] {
  const best: { [n: number]: FileRow } = {};
  const out: FileRow[] = [];
  rows.forEach((r) => {
    if (r.episode === null) {
      out.push(r);
      return;
    }
    const cur = best[r.episode];
    if (!cur) {
      best[r.episode] = r;
      return;
    }
    const a = hasProgress(r);
    const b = hasProgress(cur);
    if ((a && !b) || (a === b && (r.tor.timestamp || 0) > (cur.tor.timestamp || 0))) best[r.episode] = r;
  });
  Object.keys(best).forEach((k) => out.push(best[+k]));
  return out;
}

/** The season shown first: the one watched last, else the newest. */
function firstSeason(g: SeriesGroup): number {
  const recent = continueWatching(g.members, 1000)[0];
  if (recent) {
    const s = g.seasons.filter((x) => seasonMembers(g, x).indexOf(recent.torrent) >= 0);
    if (s.length) return s[s.length - 1];
  }
  const known = g.seasons.filter((x) => x !== NO_SEASON);
  return known.length ? known[known.length - 1] : g.seasons[0];
}

/** The episode «Смотреть» starts: one in progress, else the first not watched, else the first. */
function nextRow(rows: FileRow[]): FileRow | null {
  const started = rows.filter((r) => resumePosition(r.tor.hash, r.file.id) > 0)[0];
  if (started) return started;
  return rows.filter((r) => !isWatched(r.tor.hash, r.file.id))[0] || rows[0] || null;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «2024-2026 · ★ 7,6 · Фантастика, Драма». */
function heroMeta(card: CatalogCard): string {
  const end = card.seasons.reduce((m, s) => Math.max(m, s.year || 0), 0);
  const now = new Date().getFullYear();
  const last = end > now ? now : end;
  const years = !card.year ? '' : last > card.year ? card.year + '-' + last : String(card.year);
  return [years, card.rating > 0 ? '★ ' + fmtNumber(card.rating, 1) : '', card.genres.slice(0, 2).map(capital).join(', ')]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The TMDB seasons the library lacks (specials skipped): `missing` are released (dated today or earlier, with aired
 * episodes, or undated but older than the newest library season), `future` are still to come (dated later, the next
 * episode's season not started yet, or undated and newer than the library's); `airDate` is '' when not known.
 */
export function seasonPlan(card: CatalogCard | null, library: number[], now: number): { missing: number[]; future: Upcoming[] } {
  if (!card) return { missing: [], future: [] };
  const today = isoDay(now);
  const future = upcomingSeasons(card, now).filter((u) => library.indexOf(u.number) < 0);
  const newest = library.reduce((m, n) => (n !== NO_SEASON && n > m ? n : m), 0);
  const missing: number[] = [];
  card.seasons.forEach((s) => {
    const n = s.number;
    if (n <= 0 || library.indexOf(n) >= 0 || missing.indexOf(n) >= 0 || future.some((u) => u.number === n)) return;
    const released = s.airDate ? s.airDate <= today : s.aired > 0 || n < newest;
    if (released) missing.push(n);
    else future.push({ number: n, airDate: '' });
  });
  missing.sort((a, b) => a - b);
  future.sort((a, b) => a.number - b.number);
  // a library season TMDB does not list (another numbering, e.g. a tracker's «season 14» of a show TMDB splits into
  // 11): the gaps say nothing then, so no season is offered as missing
  const known = card.seasons.map((s) => s.number);
  const otherNumbering = known.length > 0 && library.some((n) => n !== NO_SEASON && known.indexOf(n) < 0);
  return { missing: otherNumbering ? [] : missing, future: future };
}

/** Runs of this many consecutive missing seasons or more share one chip. */
export const RUN_MIN = 4;

/** The missing seasons grouped into chips: the first season of each chip → its last (itself for a single season). */
export function missingChips(missing: number[]): { [first: number]: number } {
  const out: { [first: number]: number } = {};
  let i = 0;
  while (i < missing.length) {
    let j = i;
    while (j + 1 < missing.length && missing[j + 1] === missing[j] + 1) j++;
    if (j - i + 1 >= RUN_MIN) out[missing[i]] = missing[j];
    else for (let k = i; k <= j; k++) out[missing[k]] = missing[k];
    i = j + 1;
  }
  return out;
}

/** Inner margin of the seasons row: a focused chip keeps this much room to the row's edge. */
const CHIP_PAD = 24;

/** The TMDB card of the series: at once from memory on a revisit, else once the lookup ends; null without one. */
function useSeriesCard(group: SeriesGroup): CatalogCard | null {
  const l = lang.value;
  const [card, setCard] = useState<CatalogCard | null>(() => cachedSeriesMatch(group.key) || null);
  const groupRef = useRef(group);
  groupRef.current = group;
  useEffect(() => {
    const hit = cachedSeriesMatch(group.key);
    if (hit !== undefined) {
      setCard(hit);
      return;
    }
    let live = true;
    matchSeries(groupRef.current).then(
      (c) => {
        if (live) setCard(c);
      },
      () => undefined, // no TMDB: the library's poster and title stay
    );
    return () => {
      live = false;
    };
  }, [group.key, l]);
  return card;
}

/** The TMDB episodes of a season by number; {} until they arrive or without TMDB. */
function useEpisodes(group: SeriesGroup, season: number): { [n: number]: Episode } {
  const [show, setShow] = useState<ShowInfo | null>(null);
  const [eps, setEps] = useState<{ [n: number]: Episode }>({});
  const l = lang.value;
  useEffect(() => {
    let live = true;
    showOf(group.named).then((s) => {
      if (live) setShow(s);
    });
    return () => {
      live = false;
    };
  }, [group.named.hash, l]);
  useEffect(() => {
    setEps({});
    if (!show || season === NO_SEASON) return;
    let live = true;
    seasonEpisodes(show, season).then((e) => {
      if (live) setEps(e);
    });
    return () => {
      live = false;
    };
  }, [show ? show.id : 0, season, l]);
  return eps;
}

/**
 * «Следить за сериями» of the whole series: on while every torrent of the group is watched (omp.w in TorrServer, read by
 * OMP on the phone). Starts from the library copy, then reads TorrServer; a switch writes every torrent.
 */
function useFollow(group: SeriesGroup): [boolean, () => void] {
  const c = client.value!;
  const hashes = group.members.map((m) => m.hash).join(',');
  const [on, setOn] = useState(() => group.members.every((m) => watchesNewEpisodes(m.data)));
  const live = useRef(true);
  const read = () =>
    Promise.all(group.members.map((m) => loadWatch(c, m.hash))).then(
      (list) => {
        if (live.current) setOn(list.every(Boolean));
      },
      () => undefined,
    );
  useEffect(() => {
    live.current = true;
    void read();
    return () => {
      live.current = false;
    };
  }, [hashes]);
  const toggle = () => {
    const next = !on;
    setOn(next);
    Promise.all(group.members.map((m) => saveWatch(c, m, next))).catch((e) => {
      toast(errorMessage(e), 'error');
      void read();
    });
  };
  return [on, toggle];
}

function Body({ group, asked }: { group: SeriesGroup; asked?: number }) {
  const c = client.value!;
  useLiveSwarm();
  const route = useMemo(() => currentRoute.peek(), []);
  const card = useSeriesCard(group);
  const now = Date.now();

  const plan = seasonPlan(card, group.seasons, now);
  const future = plan.future;
  const missing = plan.missing;
  const gaps = missingChips(missing);
  const gapFirsts = Object.keys(gaps).map((k) => +k);
  const chips = group.seasons.concat(gapFirsts, future.map((u) => u.number)).sort((a, b) => a - b);
  const seasonsRef = useRef<HTMLDivElement>(null);
  // the row does not wrap: it scrolls sideways so the focused chip is whole, with a margin
  const showChip = (n: number) => {
    const box = seasonsRef.current;
    const chip = box ? (box.querySelector('[data-fk="season-' + n + '"]') as HTMLElement | null) : null;
    if (!box || !chip) return;
    box.scrollLeft = scrollToShow(box.scrollLeft, box.clientWidth, chip.offsetLeft, chip.offsetWidth, CHIP_PAD);
  };
  const remembered = chosenSeason.get(route);
  const [chosen, setChosen] = useState(() =>
    remembered !== undefined ? remembered : asked !== undefined && group.seasons.indexOf(asked) >= 0 ? asked : firstSeason(group),
  );
  const season = chips.indexOf(chosen) >= 0 ? chosen : firstSeason(group);
  const pick = (n: number) => {
    if (n === season) return;
    setChosen(n);
    chosenSeason.set(route, n);
  };
  const eps = useEpisodes(group, season);
  const [follow, toggleFollow] = useFollow(group);
  // «Озвучка»: the dub remembered for the whole series from the players
  const dub = useSeriesDub(group.members, c);
  const openDub = () => {
    const options = dub.choices.map((o) => ({ label: tvGlyphs(o.label), value: o.value }));
    choose(t('series.dubTitle'), options, dub.value, 'series-dub').then((v) => {
      if (v === null) return;
      dub.pick(v).catch((e) => toast(errorMessage(e), 'error'));
    });
  };

  const rows = seasonRows(group, season); // progress decides which copy of an episode is shown
  const target = nextRow(rows);
  const members = seasonMembers(group, season);
  const releases = members.length ? members : group.members;
  // «В лучшем качестве»: the chosen season's torrents the upgrade search can handle
  const upgradable = members.filter((m) => canUpgrade(m, c.files(m)));
  const [better, setBetter] = useState<Torrent | null>(null);
  const openBetter = () => {
    if (upgradable.length === 1) {
      setBetter(upgradable[0]);
      return;
    }
    const options = upgradable.map((m) => ({ label: joinMeta([tvGlyphs(libraryTitle(m).title), qualityOrUnknown(displayTitle(m)), m.torrent_size ? fmtSize(m.torrent_size) : '']), value: m.hash }));
    choose(t('tv.better.which'), options, undefined, 'series-better').then((hash) => {
      const m = upgradable.filter((x) => x.hash === hash)[0];
      if (m) setBetter(m);
    });
  };

  useEffect(() => {
    refreshViewed(c);
    restoreFocus('SERIES-ACTIONS');
  }, []);

  const play = (r: FileRow) => {
    const queue = buildTorrentQueue(c, r.tor, c.files(r.tor));
    const index = queue.findIndex((q) => q.fileIndex === r.file.id);
    if (index >= 0) navigate({ name: 'player', queue, index });
  };

  const releaseLabel = (m: Torrent) =>
    joinMeta([tvGlyphs(libraryTitle(m).title), qualityOrUnknown(displayTitle(m)), externalNoteText(c.files(m)), m.torrent_size ? fmtSize(m.torrent_size) : '']);
  // «Раздачи · N»: OK opens a release, red deletes it (a release of this season only: a pack of several seasons stays)
  const openReleases = () => {
    if (releases.length === 1) {
      navigate({ name: 'torrent', hash: releases[0].hash });
      return;
    }
    const options = releases.map((m) => ({ label: releaseLabel(m), value: m.hash }));
    const canRed = (hash: string) => {
      const m = members.filter((x) => x.hash === hash)[0];
      if (!m || members.length < 2) return false;
      if (!onlyThisSeason(group, season, m)) {
        toast(t('series.releaseDeletePack'));
        return false;
      }
      return true;
    };
    chooseOrDelete(t('series.releasesTitle'), options, canRed, t('series.releasesHintDelete'), 'series-releases', {
      ok: t('series.releasesHintOk'),
      back: t('series.releasesHintBack'),
    }).then((r) => {
      if (!r) return;
      if (!r.red) {
        navigate({ name: 'torrent', hash: r.value });
        return;
      }
      const m = members.filter((x) => x.hash === r.value)[0];
      if (m) void removeRelease(m);
    });
  };

  // the red key in «Раздачи»: what was watched in it moves to the release that stays, then it goes; with two or more
  // left the list opens again for the next one
  // one delete at a time, from the confirm to the remove: a list opened again meanwhile must not delete the keeper
  const deleting = useRef(false);
  const removeRelease = async (m: Torrent) => {
    if (deleting.current) return;
    deleting.current = true;
    try {
      await removeReleaseNow(m);
    } finally {
      deleting.current = false;
    }
  };
  const removeReleaseNow = async (m: Torrent) => {
    // the release the season goes on in: the one of the next episode
    const current = target ? target.tor : null;
    const isCurrent = !!current && current.hash === m.hash;
    const keeper = isCurrent || !current ? pickKeeper(members, m) : current;
    if (!keeper) return;
    const vars = { name: releaseLabel(m), keeper: releaseLabel(keeper) };
    const ask = isCurrent ? t('series.releaseDeleteCurrentAsk', vars) : t('series.releaseDeleteAsk', vars);
    if (!(await confirmDialog(ask, t('common.delete'), 'series-release-delete'))) return;
    let carried = await carryWatch(c, m, keeper, season);
    if (!carried.ok && carried.lost) {
      if (!(await confirmDialog(tp('series.releaseDeleteLossAsk', carried.lost, { keeper: vars.keeper }), t('common.delete'), 'series-release-delete'))) return;
      carried = await carryWatch(c, m, keeper, season, { allowLoss: true });
    }
    if (!carried.ok || !torrents.value.some((x) => x.hash === keeper.hash)) {
      toast(t('series.releaseCarryFailed'), 'error');
      return;
    }
    try {
      await c.remove(m.hash);
    } catch (e) {
      toast(errorMessage(e), 'error');
      return;
    }
    torrents.value = torrents.value.filter((x) => x.hash !== m.hash);
    forgetRemoved(m.hash);
    toast(t('series.releaseDeleted'));
    if (members.filter((x) => x.hash !== m.hash).length > 1) setReopen((n) => n + 1);
    else restoreFocus('SERIES-ACTIONS');
  };
  // the list again after a delete, built from the releases left (this render's `members`)
  const [reopen, setReopen] = useState(0);
  useEffect(() => {
    if (reopen && releases.length > 1) openReleases();
  }, [reopen]);

  // red on an episode row: mark it watched
  const rowByKey = useRef<{ [k: string]: FileRow }>({});
  rowByKey.current = {};
  rows.forEach((r) => {
    rowByKey.current[rowKey(r)] = r;
  });
  useKeys((a) => {
    if (a !== 'red') return false;
    let k = '';
    try {
      k = getCurrentFocusKey() || '';
    } catch (e) {
      k = '';
    }
    const r = rowByKey.current[k];
    if (!r) return false;
    markWatched(r.tor.hash, r.file.id);
    toast(t('series.markedWatched'));
    return true;
  });

  const pill = card ? seriesPill(card, now) : null;
  const meta = card ? heroMeta(card) : groupLabel(group);
  const title = seriesTitle(group, card);
  const seasonMeta = card ? card.seasons.filter((s) => s.number === season)[0] : undefined;
  const posterUrl = (seasonMeta && seasonMeta.poster) || (card && card.poster) || '';

  // the TMDB episodes announced after the season's last one here (dated today or later), as on the phone; a season
  // whose files carry no episode numbers cannot be placed, so it gets none
  const numbered = rows.filter((r) => r.episode !== null);
  const coming =
    season !== NO_SEASON && (numbered.length || !rows.length)
      ? comingEpisodes({ [season]: numbered.reduce((m, r) => Math.max(m, r.episode as number), 0) }, { [season]: eps }, isoDay(now))
      : [];
  const futureSeason = future.filter((u) => u.number === season)[0];
  const isMissing = gapFirsts.indexOf(season) >= 0;
  const runLast = isMissing ? gaps[season] : season;
  // the search for a missing season; the chip keeps the focus to come back to
  const findMissing = () => {
    if (!card) return;
    setFocus('season-' + season);
    navigate({ name: 'add', query: torrentQuery(card, season), run: true });
  };

  return (
    <>
      <div class={'series-hero' + (card && card.backdrop ? ' with-backdrop' : '')}>
        {card && card.backdrop ? (
          <div class="series-backdrop">
            <img src={card.backdrop} alt="" />
            <div class="series-shade" />
          </div>
        ) : null}
        <div class="series-poster">{posterUrl ? <CachedImg src={posterUrlFor(posterUrl, 280)} w={280} /> : <Poster t={group.lead} showTitle box={280} />}</div>
        <div class="series-info">
          <h1>{tvGlyphs(title)}</h1>
          <div class="series-kicker">{season !== NO_SEASON ? t('library.season', { n: season }) : t('series.noSeason')}</div>
          {pill && (
            <div class="series-status">
              <SeriesPill pill={pill} inline />
            </div>
          )}
          {meta && <div class="muted series-meta">{meta}</div>}
          {card && card.overview ? <p class="series-overview">{card.overview}</p> : null}
          <FocusGroup focusKey="SERIES-ACTIONS" className="row series-actions" preferredChildFocusKey="series-watch">
            {target && (
              <Button
                focusKey="series-watch"
                onFocused={toTop}
                label={target.code ? t('series.watchEp', { code: target.code }) : t('torrent.watch')}
                onPress={() => play(target)}
              />
            )}
            <Button focusKey="series-releases"
                onFocused={toTop} label={t('series.releasesBtn', { n: releases.length })} onPress={openReleases} />
            {upgradable.length > 0 && <Button focusKey="series-better"
                onFocused={toTop} label={t('torrent.better.find')} onPress={openBetter} />}
            <Focusable focusKey="series-follow" onFocused={toTop} className="button series-follow" role="button" onPress={toggleFollow}>
              {t('series.follow') + ': '}
              <span class="series-follow-state" role="switch" aria-label={t('series.follow')} aria-checked={follow}>
                {t(follow ? 'series.followOn' : 'series.followOff')}
              </span>
            </Focusable>
            <Focusable focusKey="series-dub" onFocused={toTop} className="button series-dub" role="button" onPress={openDub}>
              {t('series.dub') + ': '}
              <span class="series-follow-state series-dub-value">{tvGlyphs(dub.text)}</span>
            </Focusable>
          </FocusGroup>
          {!phoneLink.value && <div class="muted series-follow-note">{t('series.followNote')}</div>}
        </div>
      </div>
      {card && card.cast.length > 0 && <CastRow cast={card.cast} groupKey="SERIES-CAST" focusPrefix="series-cast-" />}
      {chips.length > 0 && (
        <div class="series-seasons" ref={seasonsRef}>
        <FocusGroup focusKey="SERIES-SEASONS" className="series-seasons-row" preferredChildFocusKey={'season-' + season}>
          {chips.map((n) => {
            const soon = future.filter((u) => u.number === n)[0];
            const gap = gapFirsts.indexOf(n) >= 0;
            const last = gap ? gaps[n] : n;
            let sub = '';
            let have: SeasonChipSub | null = null;
            if (soon) sub = soon.airDate ? t('series.seasonComes', { date: airDateText(soon.airDate, now) }) : t('series.soonTv');
            else if (gap) sub = t('series.notInMediaShort');
            else {
              // what is there first, then the watched part: «6 из 10 серий · смотрели 1»
              const list = n === season ? rows : seasonRows(group, n);
              const done = list.filter((r) => isWatched(r.tor.hash, r.file.id)).length;
              have = seasonChipSub(list.length, tmdbEpisodeCount(card, n, n === season ? eps : null), done);
            }
            return (
              <Focusable
                key={n}
                focusKey={'season-' + n}
                className={'season-chip' + (soon ? ' chip-future' : '') + (gap ? ' chip-future chip-missing' : '') + (n === season ? ' on' : '')}
                role="button"
                onFocused={() => showChip(n)}
                onArrow={arrowUpToAbove('season-' + n)}
                onPress={() => pick(n)}
              >
                <div class="chip-name">
                  {(gap ? '+ ' : '') + (n === NO_SEASON ? t('series.noSeason') : last > n ? t('series.seasonsRange', { a: n, b: last }) : t('library.season', { n }))}
                </div>
                <div class="chip-sub">
                  {have ? (
                    <>
                      {have.episodes}
                      {have.watched ? ' · ' : ''}
                      {have.all ? <Icon name="check" size={20} class="chip-check" /> : null}
                      {have.watched}
                    </>
                  ) : (
                    sub
                  )}
                </div>
              </Focusable>
            );
          })}
        </FocusGroup>
        </div>
      )}
      {members.map((m) => {
        const swarm = knownSwarmText(m);
        const who = members.length > 1 ? qualityOrUnknown(displayTitle(m)) : '';
        const swarmLine = joinMeta([who, swarm]);
        const dead = isDeadRelease(m.hash);
        const find = canUpgrade(m, c.files(m));
        return (
          <div key={m.hash}>
            {swarmLine ? <div class="muted series-swarm">{swarmLine}</div> : null}
            {dead && (
              <FocusGroup focusKey={'series-dead-' + m.hash} className="series-dead">
                <div>{t('torrent.deadRelease')}</div>
                {find && <Button focusKey={'series-dead-find-' + m.hash} testAnchor="series-dead-find" label={t('torrent.better.find')} onPress={() => setBetter(m)} />}
              </FocusGroup>
            )}
          </div>
        );
      })}
      {(rows.length > 0 || coming.length > 0) && <h2 class="series-eps-title">{t('titleCard.episodes')}</h2>}
      <FocusGroup focusKey="SERIES-EPISODES" className="series-episodes">
        {rows.map((r, i) => {
          const hash = r.tor.hash;
          const watched = isWatched(hash, r.file.id);
          const ratio = progressRatio(hash, r.file.id);
          const at = resumePosition(hash, r.file.id);
          const p = getLocalProgress(hash, r.file.id);
          const left = !watched && at > 0 && p && p.duration > 0 ? Math.max(1, Math.round((p.duration - at) / 60)) : 0;
          const ep = r.episode !== null ? eps[r.episode] : undefined;
          const name = ep && ep.title ? ep.title : cleanFileName(stripExt(baseName(r.file.path)));
          const runtime = (ep && ep.runtime > 0 ? ep.runtime : 0) || (card && card.runtime > 0 ? card.runtime : 0);
          const status = left ? t('series.left', { n: left }) : (r.file.length ? fmtSize(r.file.length) : '');
          const badge = r.episode !== null ? String(r.episode) : r.code || '-';
          return (
            <Focusable key={rowKey(r)} focusKey={rowKey(r)} className="list-item ep-row ep-in" onPress={() => play(r)} onArrow={arrowUpToAbove(rowKey(r))} onFocused={i === rows.length - 1 && coming.length ? () => revealComing() : undefined}>
              <span class="ep ep-num">{badge}</span>
              <span class="ep-main">
                <span class="name">{tvGlyphs(name)}</span>
                <span class="ep-sub">{tvGlyphs(joinMeta([runtime > 0 ? fmtDuration(runtime) : '', status]))}</span>
                {!watched && ratio > 0 && (
                  <span class="bar">
                    <ProgressBar ratio={ratio} />
                  </span>
                )}
              </span>
              <span class="check">{watched ? <Icon name="check" size={28} /> : null}</span>
            </Focusable>
          );
        })}
        {/* the episodes announced after the last one here: muted and dashed, not focusable, no OK */}
        <ComingRows
          list={coming}
          now={now}
          lines
          runtime={(e) => {
            const hit = eps[e.episode];
            return (hit && hit.runtime > 0 ? hit.runtime : 0) || (card && card.runtime > 0 ? card.runtime : 0);
          }}
        />
      </FocusGroup>
      {!rows.length && !coming.length && futureSeason && (
        <div class="empty">
          {futureSeason.airDate ? t('series.seasonComes', { date: airDateText(futureSeason.airDate, now) }) : t('series.dateUnknown')}
        </div>
      )}
      {isMissing && card && (
        <div class="series-missing">
          <div class="muted">{runLast > season ? t('series.notInMediaRange') : t('series.notInMedia')}</div>
          {!STORE_BUILD && (
            <FocusGroup focusKey="SERIES-MISSING" className="row">
              <Button focusKey="series-find" label={t('titleCard.findTorrents')} onPress={findMissing} />
            </FocusGroup>
          )}
        </div>
      )}
      {better && (
        <BetterDialog
          torrent={better}
          files={c.files(better)}
          // the series screen stays: the group picks up the new torrent from the refreshed list
          onReplaced={() => setBetter(null)}
          onClose={() => setBetter(null)}
          focusAfterReplace={['series-watch', 'series-releases']}
        />
      )}
      <div class="hints">
        {t('series.hintOk')} · {t('series.hintSeasons')} · <KeyDot color="red" /> {t('series.hintWatched')} · {t('series.hintBack')}
      </div>
    </>
  );
}

function rowKey(r: FileRow): string {
  return 'ep-' + r.tor.hash + '-' + r.file.id;
}

/** A button in the top row took the focus: the screen goes back to the top so the whole header shows. */
const toTop = () => scrollScreenToTop(document.querySelector('.series-actions'));

export function SeriesScreen({ seriesKey, season }: { seriesKey: string; season?: number }) {
  progressVersion.value; // re-render when the progress changes
  serverViewed.value;
  const list = torrents.value;
  const group = useMemo(() => findGroup(list, seriesKey), [list, seriesKey]);
  useEffect(() => {
    if (group) return;
    toast(t('series.goneTv'));
    goBack();
  }, [!!group]);
  return (
    <FocusGroup focusKey="SERIES" className="screen series">
      {group ? <Body group={group} asked={season} /> : null}
    </FocusGroup>
  );
}
