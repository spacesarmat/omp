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
 * title / person / seasonCard - TMDB discovery and the tracker release list of one title; news / subFindings /
 * monitor - subscriptions that search those same trackers on a schedule; sources / sourceSite / flaresolverr - the
 * trackers themselves; localServer - downloads the TorrServer binary (in this build the user installs it
 * themselves); install - pushing APKs onto other devices outside the store; audiobookSearch - tracker search for
 * audio.
 *
 * Two screens are deliberately absent: they are also the door to media the user owns, so they stay open and are
 * gated inside. `series` shows seasons and episodes of a saved series and plays them; its tracker action is
 * `canUpgrade`, which already returns false here. `add` is the search field of the catalogue; in this build it
 * keeps the «Мои» scope (the user's own server) and does not offer the «Обзор» / «Источники» tabs.
 */
const STORE_HIDDEN = [
  'title', 'person', 'seasonCard',
  'news', 'subFindings', 'monitor',
  'sources', 'sourceSite', 'flaresolverr',
  'localServer', 'install', 'audiobookSearch',
];

/** Exported so a test mock derives its copy from this list instead of repeating it. */
export const STORE_HIDDEN_ROUTES: string[] = STORE_HIDDEN;

/** True when this screen must not open in the store build (always false in a normal build). */
export function storeHiddenRoute(name: string): boolean {
  return STORE_BUILD && STORE_HIDDEN.indexOf(name) >= 0;
}