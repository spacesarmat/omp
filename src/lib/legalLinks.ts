import { lang } from '../i18n';

const SITE = 'https://omp-player.online';

/**
 * The privacy policy the app must show the person: RuStore moderation (п. 5.1) requires it to be reachable by a
 * link and to be in Russian. The site keeps two versions - /privacy (ru) and /privacy/en - so every other
 * interface language gets the English one rather than nothing.
 */
export function privacyUrl(at: string = lang.value): string {
  return at === 'ru' ? SITE + '/privacy' : SITE + '/privacy/en';
}
