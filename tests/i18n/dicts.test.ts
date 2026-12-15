import { describe, it, expect } from 'vitest';
import { DICTS, LANGS, loadDict, type Lang } from '../../src/i18n';
import { ru } from '../../src/i18n/ru';

type Node = { [k: string]: unknown };

const CYRILLIC = /[А-Яа-яЁёІіЇїЄєҐґ]/;
/** Languages that must not carry Cyrillic in their pack. */
const NO_CYRILLIC: Lang[] = ['en', 'uz', 'tk', 'az', 'ro', 'hy', 'ka'];
/** Languages declining one/few/many like Russian (ro with its own rule, same forms). */
const SLAVIC_FORMS: Lang[] = ['ru', 'uk', 'be', 'ro'];

function isObj(v: unknown): v is Node {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isRuPlural(v: unknown): boolean {
  return isObj(v) && typeof v.one === 'string' && typeof v.few === 'string' && typeof v.many === 'string';
}

function placeholders(s: string): string[] {
  const out: string[] = [];
  s.replace(/\{(\w+)\}/g, (_m, k: string) => {
    if (out.indexOf(k) < 0) out.push(k);
    return '';
  });
  return out.sort();
}

interface Problem {
  key: string;
  issue: string;
}

/** Walks the Russian dictionary and a pack together and lists every mismatch. */
function compare(r: Node, e: Node, path: string, problems: Problem[], lang: Lang): void {
  const keys = Object.keys(r).concat(Object.keys(e).filter((k) => !(k in r)));
  const noCyr = NO_CYRILLIC.indexOf(lang) >= 0;
  const slavic = SLAVIC_FORMS.indexOf(lang) >= 0;
  for (const k of keys) {
    const p = path ? path + '.' + k : k;
    const rv = r[k];
    const ev = e[k];
    if (!(k in r)) {
      problems.push({ key: p, issue: 'extra in ' + lang });
      continue;
    }
    if (!(k in e)) {
      problems.push({ key: p, issue: 'missing in ' + lang });
      continue;
    }
    if (typeof rv === 'string') {
      if (typeof ev !== 'string') {
        problems.push({ key: p, issue: lang + ' is not a string' });
        continue;
      }
      if (!rv) problems.push({ key: p, issue: 'empty ru' });
      if (!ev) problems.push({ key: p, issue: 'empty ' + lang });
      if (noCyr && CYRILLIC.test(ev)) problems.push({ key: p, issue: 'Cyrillic in ' + lang });
      if (placeholders(rv).join() !== placeholders(ev).join()) problems.push({ key: p, issue: 'placeholders differ' });
    } else if (isRuPlural(rv)) {
      const rp = rv as Node;
      const forms = isObj(ev) ? (ev as Node) : null;
      const shapeOk = forms && (slavic
        ? typeof forms.one === 'string' && typeof forms.few === 'string' && typeof forms.many === 'string' && Object.keys(forms).length === 3
        : typeof forms.one === 'string' && typeof forms.other === 'string' && Object.keys(forms).length === 2);
      if (!shapeOk) {
        problems.push({ key: p, issue: lang + ' plural must have exactly ' + (slavic ? 'one/few/many' : 'one/other') });
        continue;
      }
      if (Object.keys(rp).length !== 3) problems.push({ key: p, issue: 'ru plural must have exactly one/few/many' });
      const list = (slavic ? [rp.one, rp.few, rp.many, forms!.one, forms!.few, forms!.many] : [rp.one, rp.few, rp.many, forms!.one, forms!.other]) as string[];
      const ref = placeholders(list[0]).join();
      list.forEach((f, i) => {
        if (!f) problems.push({ key: p, issue: 'empty plural form ' + i });
        if (placeholders(f).join() !== ref) problems.push({ key: p, issue: 'plural placeholders differ in form ' + i });
        if (placeholders(f).indexOf('n') < 0) problems.push({ key: p, issue: 'plural form ' + i + ' lacks {n}' });
        if (noCyr && i >= 3 && CYRILLIC.test(f)) problems.push({ key: p, issue: 'Cyrillic in ' + lang });
      });
    } else if (isObj(rv)) {
      if (!isObj(ev)) {
        problems.push({ key: p, issue: lang + ' is not an object' });
        continue;
      }
      compare(rv, ev, p, problems, lang);
    } else {
      problems.push({ key: p, issue: 'ru value is neither a string, a plural nor a group' });
    }
  }
}

describe('dictionaries', () => {
  it('every language pack has the same keys, placeholders and plural forms as ru', async () => {
    // the packs load on demand now, so the checker has to ask for all of them before comparing
    await Promise.all(LANGS.map((l) => loadDict(l)));
    const landed = Object.keys(DICTS).sort();
    expect(landed).toEqual([...LANGS].sort());
    const problems: Problem[] = [];
    for (const [l, dict] of Object.entries(DICTS)) {
      if (l === 'ru') continue;
      compare(ru as unknown as Node, dict as Node, '', problems, l as Lang);
    }
    expect(problems).toEqual([]);
  });

  it('helpRank never talks about hiring or hands', async () => {
    // The pair was machine-translated from the English «picks»/«releases»: recruitment in eight packs and body
    // parts in the hint. Packs load on demand, so this test loads them itself instead of relying on the parity
    // test above having run first.
    const WRONG = /qəbul|işe almak|qabul qilish|қабылдау|кабыл алу|հավաքագրում|რეკრუტირ|ҷалб|əlləri|ձեռք|ხელ|қолдар|колдор|дастҳо|qo'llar|eller/i;
    // the exact strings the packs shipped before the fix: without them here the pattern could silently stop
    // matching anything, and the Turkmen pair (işe almak, ellereri) has no Cyrillic form that would catch it
    for (const old of [
      'İşə qəbulun yaxşılaşdırılmasına kömək etmək üçün',
      'Anonimləşdirilmiş brauzer məlumatları uğurlu əlləri prioritetləşdirməyə kömək edir.',
      'Օգնել բարելավել նոր աշխատակիցների հավաքագրումը',
      'Անանունացված զննարկման տվյալները օգնում են առաջնահերթություն տալ հաջող ձեռքերին։',
      'დამხმარე რეკრუტირების გაუმჯობესებაში',
      'ანონიმური დათვალიერების მონაცემები ეხმარება წარმატებული ხელების პრიორიტეტიზაციაში.',
      'Жұмысқа қабылдауды жақсартуға көмектесу',
      'Анонимделген шолу деректері табысты қолдарға басымдық беруге көмектеседі.',
      'Жумушка кабыл алууну жакшыртууга жардам берүү',
      'Анонимдештирилген браузердик маалыматтар ийгиликтүү колдорду артыкчылык менен тандоого жардам берет.',
      'Барои беҳтар кардани ҷалб',
      'Маълумоти анонимишудаи браузерӣ ба афзалият додани дастҳои муваффақ кӯмак мекунад.',
      'Işgärleri işe almak işini gowulandyrmaga kömek etmek',
      'Anonimleşdirilen gözleg maglumatlary üstünlikli ellereri ileri tutmaga kömek edýär.',
      'Ishga qabul qilishni yaxshilashga yordam berish uchun',
      "Anonimlashtirilgan brauzer ma'lumotlari muvaffaqiyatli qo'llarni ustuvor qilishga yordam beradi.",
    ]) {
      expect(old, 'the pattern must still reject ' + old.slice(0, 24)).toMatch(WRONG);
    }
    await Promise.all(LANGS.map((l) => loadDict(l)));
    for (const lang of LANGS) {
      const settings = (DICTS[lang] as unknown as Node).settings as Node;
      expect(String(settings.helpRank), lang + ' helpRank').not.toMatch(WRONG);
      expect(String(settings.helpRankHint), lang + ' helpRankHint').not.toMatch(WRONG);
    }
  });
  it('the checker catches mismatches', () => {
    const problems: Problem[] = [];
    compare(
      { a: 'Вход на {site}', b: { one: '{n} раз', few: '{n} раза', many: '{n} раз' }, c: 'x' },
      { a: 'Sign in', b: { one: 'once', other: '{n} times' }, d: 'y' },
      '',
      problems,
      'en',
    );
    expect(problems.map((x) => x.key + ': ' + x.issue)).toEqual([
      'a: placeholders differ',
      'b: plural placeholders differ in form 3',
      'b: plural form 3 lacks {n}',
      'c: missing in en',
      'd: extra in en',
    ]);
  });
});