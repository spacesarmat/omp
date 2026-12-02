// The TMDB show of a series torrent and the episodes of the seasons its files belong to (the torrent screens of the
// TV and the phone: names, and the announced episodes after the last one). Never blocks: null / {} until the data
// arrives (and for good when TMDB cannot be reached).
import { useEffect, useState } from 'preact/hooks';
import type { Torrent } from '../api/types';
import { rememberEpisodeName, savedSeasonNames, seasonEpisodes, showForTorrent, showOf, type EpisodeMap, type ShowInfo } from './episodeNames';
import { seriesMatchVersion } from './seriesMatch';
import { lang } from '../i18n';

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
        if (hash) {
          Object.keys(m).forEach((k) => {
            const row = m[+k];
            rememberEpisodeName(hash, n, +k, row && row.title ? row.title : '', at);
          });
        }
        setEps((cur) => ({ ...cur, [n]: m }));
      });
    });
    return () => {
      alive = false;
    };
  }, [show, wanted, hash, matchVersion]);
  return { show, eps };
}
