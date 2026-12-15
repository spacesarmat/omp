import { describe, expect, it } from 'vitest';
import { DICTS, LANGS, loadDict, type Lang } from '../../src/i18n';
import { ru } from '../../src/i18n/ru';

/**
 * Ratchet for the machine-translation debt around «раздача» (release).
 *
 * Seven packs render the English «releases» as hands, gifts, contracts or signals, so a user of those languages
 * reads «find the handworkers for the season» in the library. Fixing the strings needs a native speaker, so this
 * test does not claim the rest is correct: it counts the values that still carry one of the unambiguous marker
 * words and fails when that count grows. When a translator fixes a page, lower the number in BASELINE in the
 * same PR - the list must only shrink.
 *
 * The marker set is deliberately narrow and high-precision: singular forms («əl», «кол», «қол», «даст», «el»,
 * «qo'l») are excluded because they occur inside ordinary words (az «Hələlik», tk «el» = country), and a ratchet
 * that flags correct text gets ignored. So this is a floor, not an inventory - the real number of bad strings is
 * larger, and every entry below was read and confirmed wrong.
 */
const MARKER: { [lang: string]: RegExp } = {
  az: /əllər|əli\b|əl işç|hədiyyə|müqavilə|siqnal/i,
  hy: /ձեռք|նվեր|ազդանշան|բանվոր|պայմանագիր/,
  kk: /қолдар|сыйлық|сигнал|жұмысқа қабылдау|келісімшарт/,
  ky: /колдор|белек|сигнал|келишим/,
  tg: /дастҳо|туҳфа|сигнал|шартнома/,
  tk: /eller|sowgat|signal|şertnama/,
  uz: /qo'llar|sovg'a|signal|shartnoma/,
};

/**
 * Measured by this test itself on 2026-12-16 over origin/main after #621 (az 23, hy 42, kk 7, ky 6, tg 5,
 * tk 7, uz 6 = 96). Every entry in the printed list was read and is genuinely wrong: hands, gifts, contracts or
 * signals where the Russian source talks about a release. Lower a number here in the same PR that fixes strings.
 */
const BASELINE: { [lang: string]: number } = { az: 23, hy: 42, kk: 7, ky: 6, tg: 5, tk: 7, uz: 6 };

function flat(node: unknown, prefix: string, out: { [path: string]: string }): { [path: string]: string } {
  if (typeof node === 'string') {
    out[prefix] = node;
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  for (const [k, v] of Object.entries(node as { [k: string]: unknown })) {
    const path = prefix ? prefix + '.' + k : k;
    if (typeof v === 'string') out[path] = v;
    else if (v && typeof v === 'object') flat(v, path, out);
  }
  return out;
}

const ruFlat = flat(ru, '', {});

/** Release-related keys whose translation still carries a marker word. */
function suspect(lang: Lang): { path: string; ru: string; now: string }[] {
  const re = MARKER[lang];
  const map = flat(DICTS[lang], '', {});
  const out: { path: string; ru: string; now: string }[] = [];
  for (const [path, value] of Object.entries(map)) {
    const source = ruFlat[path];
    if (!source || !/разда/i.test(source)) continue;
    if (re.test(value)) out.push({ path, ru: source, now: value });
  }
  return out;
}

describe('release-term debt ratchet', () => {
  it('the detector finds the known bad strings and nothing invented', async () => {
    await Promise.all(LANGS.map((l) => loadDict(l)));
    // the detector must not be vacuous: it has to catch at least the worst known phrase in each pack
    const cases: { [lang: string]: string[] } = {
      az: ['titleCard.findTorrents', 'now.noRelease'],
      hy: ['now.noRelease', 'titleCard.findTorrents'],
      kk: ['settings.tvSearchHint', 'titleCard.findSeason'],
      ky: ['now.noRelease', 'news.noFindingsMatch'],
      tg: ['news.noFindingsMatch', 'news.foundReleases'],
      tk: ['titleCard.findSeason', 'news.noFindingsMatch'],
      uz: ['titleCard.findSeason', 'settings.followNew'],
    };
    for (const [lang, paths] of Object.entries(cases)) {
      const found = suspect(lang as Lang).map((x) => x.path);
      for (const p of paths) expect(found, lang + ' must report ' + p).toContain(p);
    }
  });

  it('no language gains new mistranslated release strings', async () => {
    await Promise.all(LANGS.map((l) => loadDict(l)));
    const over: string[] = [];
    for (const lang of Object.keys(BASELINE) as Lang[]) {
      const list = suspect(lang);
      if (list.length <= BASELINE[lang]) continue;
      over.push(
        lang + ': ' + BASELINE[lang] + ' -> ' + list.length + '\n' +
          list.map((x) => '  ' + x.path + ' :: ' + x.ru.slice(0, 40) + ' -> ' + x.now.slice(0, 40)).join('\n'),
      );
    }
    if (over.length) throw new Error('release-term debt grew:\n' + over.join('\n'));
  });
});
