// LG Content Store build: a home-media player for the user's own TorrServer, without public torrent search or
// discovery. The flag is baked at build time (vite.store.config.ts); every regular build keeps it false, so the
// full-featured sideload/dev-mode app is unchanged. Features are gated, not removed.
declare const __STORE_BUILD__: boolean;

export const STORE_BUILD: boolean = __STORE_BUILD__;

/** Public torrent search / discovery (the add screen, tracker sources, TMDB title/person lookup) is off in the store build. */
export function publicSearchEnabled(): boolean {
  return !STORE_BUILD;
}

/**
 * Screens the phone must not open in the store build. Each of them exists to find other people's releases (or to
 * install software outside the store), which is what the store rules forbid; everything a user already owns stays
 * reachable: their TorrServer library, playback, the remote, settings, the account.
 *
 * add / title / person / seasonCard / series - searching trackers for a release; news / subFindings / monitor -
 * subscriptions that search those same trackers on a schedule; sources / sourceSite / flaresolverr - the trackers
 * themselves; localServer - downloads the TorrServer binary (in this build the user installs it themselves);
 * install - pushing APKs onto other devices outside the store; audiobookSearch - the same tracker search for audio.
 */
const STORE_HIDDEN = [
  'add', 'title', 'person', 'seasonCard', 'series',
  'news', 'subFindings', 'monitor',
  'sources', 'sourceSite', 'flaresolverr',
  'localServer', 'install', 'audiobookSearch',
];

/** True when this screen must not open in the store build (always false in a normal build). */
export function storeHiddenRoute(name: string): boolean {
  return STORE_BUILD && STORE_HIDDEN.indexOf(name) >= 0;
}