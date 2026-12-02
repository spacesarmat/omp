// The TMDB show of a series torrent and the episodes of the seasons its files belong to (the torrent screens of the
// TV and the phone: names, and the announced episodes after the last one). Never blocks: null / {} until the data
// arrives (and for good when TMDB cannot be reached).
import { useEffect, useState } from 'preact/hooks';
import type { Torrent } from '../api/types';
import { realEpisodeName, rememberSeasonNames, savedSeasonNames, seasonEpisodes, showForTorrent, showOf, type EpisodeMap, type ShowInfo } from './episodeNames';
import type { Episode } from '../catalog/tmdb';
import { seriesMatchVersion } from './seriesMatch';
import { lang } from '../i18n';

/**
 * Fresh TMDB answers over the names read from storage: the new data wins, but where the fresh row has only
 * a placeholder («Episode 7») the saved title stays, and a season that failed to load (an empty answer)
 * keeps every saved name instead of blanking the list.
 */
export function mergeSeasonEpisodes(saved: { [ep: number]: Episode }, fresh: { [ep: number]: Episode }): { [ep: number]: Episode } {
  const out: { [ep: number]: Episode } = {};
  Object.keys(saved).forEach((k) => {
    out[+k] = saved[+k];
  });
  Object.keys(fresh).forEach((k) => {
    const f = fresh[+k];
    const old = out[+k];
    out[+k] = old && !realEpisodeName(f.title) ? { n: f.n, title: old.title, airDate: f.airDate, runtime: f.runtime, overview: f.overview } : f;
  });
  return out;
}

export function useTmdbEpisodes(tor: Torrent | null | undefined, seasons: number[], enabled: boolean, viaSeries = false): { show: ShowInfo | null; eps: EpisodeMap } {
  const [show, setShow] = useState<ShowInfo | null>(null);
  const [eps, setEps] = useState<EpisodeMap>({});
  const hash = tor ? tor.hash : '';
  const title = tor ? tor.title || '' : '';
  const matchVersion = seriesMatchVersion.value;
  useEffect(() => {
    setShow(null);
    if (!tor || !enabled) return;
    let alive = true;
    (viaSeries ? showForTorrent(tor) : showOf(tor)).then((s) => alive && setShow(s));
    return () => {
      alive = false;
    };
  }, [hash, title, enabled, viaSeries, matchVersion]);
  const wanted = seasons.join(',');
  useEffect(() => {
    if (!wanted) {
      setEps({});
      return;
    }
    // the language the answers belong to: a season that arrives after a switch is filed under its own
    const at = lang.peek();
    const seeded: EpisodeMap = {};
    if (hash) {
      seasons.forEach((n) => {
        const saved = savedSeasonNames(hash, n);
        if (Object.keys(saved).length) seeded[n] = saved;
      });
    }
    setEps(seeded);
    if (!show) return;
    let alive = true;
    seasons.forEach((n) => {
      seasonEpisodes(show, n).then((m) => {
        if (!alive) return;
        // fresh answers win; a saved title is kept where TMDB has only a placeholder, and a season that
        // failed to load (seasonEpisodes answers {}) must not erase the names read from storage
        const merged = mergeSeasonEpisodes(seeded[n] || {}, m);
        if (hash) rememberSeasonNames(hash, n, merged, at);
        // the answer belongs to the language it was asked in: it is stored whatever happens, but shown
        // only while that language is still the one on screen
        if (lang.peek() === at) setEps((cur) => ({ ...cur, [n]: merged }));
      });
    });
    return () => {
      alive = false;
    };
  }, [show, wanted, hash, matchVersion]);
  return { show, eps };
}
