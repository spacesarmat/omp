import { describe, expect, it } from 'vitest';
import { DICTS, LANGS, loadDict, type Lang } from '../../src/i18n';
import { ru } from '../../src/i18n/ru';

/**
 * Ratchet for the machine-translation debt around «раздача» (release).
 *
 * Seven packs render the English «releases» as hands, gifts, contracts or signals, so a user of those languages
 * reads «find the handworkers for the season» in the library. Fixing the strings needs a native speaker, so this
 * test does not claim the rest is correct: it counts the values that still carry one of the unambiguous marker
 * words and fails when that count grows. When a translator fixes a page, lower the number in BASELINE in the same
 * PR - the list must only shrink, and fixing a string must never break this test.
 *
 * The marker set is deliberately narrow and high-precision: singular forms («əl», «кол», «қол», «даст», «el»,
 * «qo'l») are excluded because they occur inside ordinary words (az «Hələlik», tk «el» = country), and a ratchet
 * that flags correct text gets ignored. So this is a floor, not an inventory - the real number of bad strings is
 * larger.
 */
const MARKER: { [lang: string]: RegExp } = {
  az: /əllər|əli\b|əl işç|hədiyyə|müqavilə|siqnal/i,
  hy: /ձեռք|նվեր|ազդանշան|բանվոր|պայմանագիր/i,
  kk: /қолдар|сыйлық|сигнал|жұмысқа қабылдау|келісімшарт/i,
  ky: /колдор|белек|сигнал|келишим/i,
  tg: /дастҳо|туҳфа|сигнал|шартнома/i,
  tk: /eller|sowgat|signal|şertnama/i,
  uz: /qo'llar|sovg'a|signal|shartnoma/i,
};

/** Known-bad phrases, one per pack, used only as synthetic input the detector must catch. */
const PROBE: { [lang: string]: string } = {
  az: 'Mövsüm üçün əl işçiləri tapın',
  hy: 'Գտնել ձեռքեր',
  kk: 'Маусымға қолдарды табыңыз',
  ky: 'Бул кол «Менин колдорумда» эмес',
  tg: 'Таърихи дастҳо ёфт шуд',
  tk: 'Möwsüm üçin elleri tap',
  uz: "Mavsum uchun qo'llarni toping",
};

/**
 * Measured by this test on 2026-12-16 over origin/main after #621: az 23, hy 43, kk 11, ky 11, tg 8, tk 14,
 * uz 14 = 124 groups. Every entry was read and is genuinely wrong. Lower a number in the PR that fixes strings.
 */
const BASELINE: { [lang: string]: number } = { az: 23, hy: 43, kk: 11, ky: 11, tg: 8, tk: 14, uz: 14 };

const PLURAL = /^(zero|one|two|few|many|other)$/;

/**
 * Flattens a dictionary to path -> text. A plural object collapses into one entry at the group path: Russian
 * has one/few/many while the other packs have one/other, so only the group path lines up across languages.
 */
function flat(node: unknown, prefix: string, out: { [path: string]: string }): { [path: string]: string } {
  if (typeof node === 'string') {
    out[prefix] = node;
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  const keys = Object.keys(node as object);
  if (keys.length > 0 && keys.every((k) => PLURAL.test(k))) {
    out[prefix] = keys
      .map((k) => (node as { [k: string]: unknown })[k])
      .filter((v): v is string => typeof v === 'string')
      .join(' ');
    return out;
  }
  for (const [k, v] of Object.entries(node as { [k: string]: unknown })) flat(v, prefix ? prefix + '.' + k : k, out);
  return out;
}

/** Release-related paths whose translation still carries a marker word. Pure: it takes the data it checks. */
export function findSuspects(
  dict: unknown,
  source: unknown,
  re: RegExp,
): { path: string; ru: string; now: string }[] {
  const map = flat(dict, '', {});
  const from = typeof source === 'string' ? {} : flat(source, '', {});
  const out: { path: string; ru: string; now: string }[] = [];
  for (const [path, value] of Object.entries(map)) {
    const ru = from[path];
    if (!ru || !/разда/i.test(ru)) continue;
    if (re.test(value)) out.push({ path, ru, now: value });
  }
  return out;
}

const ruFlat = flat(ru, '', {});

describe('release-term debt ratchet', () => {
  it('the detector catches the known bad phrase and ignores correct text', () => {
    // synthetic input on purpose: making the real packs keep a wrong string would block the fixes this exists for
    for (const [lang, phrase] of Object.entries(PROBE)) {
      expect(findSuspects({ a: phrase }, { a: 'Найти раздачи на сезон' }, MARKER[lang]).map((x) => x.path), lang + ' must flag its known bad phrase').toEqual(['a']);
      expect(findSuspects({ a: 'Всё правильно' }, { a: 'Найти раздачи' }, MARKER[lang]), lang + ' must not flag correct text').toEqual([]);
      expect(findSuspects({ a: phrase }, { a: 'Фильм добавлен в список' }, MARKER[lang]), lang + ' must only look at release strings').toEqual([]);
    }
  });

  it('the detector ignores letter case', () => {
    expect(findSuspects({ a: 'Қолдар бұрыннан бар' }, { a: 'Такая раздача уже есть' }, MARKER.kk).length).toBe(1);
    expect(findSuspects({ a: 'ƏLLƏRİ aç' }, { a: 'Открыть раздачу' }, MARKER.az).length).toBe(1);
  });

  it('a plural form in another pack is checked against the Russian plural', () => {
    const hit = findSuspects(
      { filters: { show: { one: 'göstər', other: 'Əli göstər {n}' } } },
      { filters: { show: { one: 'Показать {n} раздачу', few: 'Показать {n} раздачи', many: 'Показать {n} раздач' } } },
      MARKER.az,
    );
    expect(hit.map((x) => x.path)).toEqual(['filters.show']);
  });

  it('every pack is loaded, so the count cannot be silently empty', async () => {
    await Promise.all(LANGS.map((l) => loadDict(l)));
    expect(Object.keys(DICTS).sort()).toEqual([...LANGS].sort());
  });

  it('no language gains new mistranslated release strings', async () => {
    await Promise.all(LANGS.map((l) => loadDict(l)));
    const over: string[] = [];
    const counts: string[] = [];
    for (const lang of Object.keys(BASELINE) as Lang[]) {
      const list = findSuspects(DICTS[lang], ruFlat, MARKER[lang]);
      counts.push(lang + '=' + list.length);
      if (list.length <= BASELINE[lang]) continue;
      over.push(lang + ': ' + BASELINE[lang] + ' -> ' + list.length + '\n' + list.map((x) => '  ' + x.path + ' :: ' + x.ru.slice(0, 40) + ' -> ' + x.now.slice(0, 40)).join('\n'));
    }
    console.log('release-term counts: ' + counts.join(' '));
    if (over.length) throw new Error('release-term debt grew:\n' + over.join('\n'));
  });
});
