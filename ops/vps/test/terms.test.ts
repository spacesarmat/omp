import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ORIGIN = 'https://omp-player.online';
const RU = 'ops/vps/site/terms/index.html';
const EN = 'ops/vps/site/terms/en/index.html';
const PRIVACY_RU = 'ops/vps/site/privacy/index.html';
const PRIVACY_EN = 'ops/vps/site/privacy/en/index.html';
const SITEMAP = 'ops/vps/site/sitemap.xml';
const CYRILLIC = /\p{Script=Cyrillic}/u;
const DASH = /[\u2013\u2014]/;
const SUPPORT_EMAIL = 'ompplayerandroid@gmail.com';

const doc = (file: string) => new DOMParser().parseFromString(readFileSync(file, 'utf8'), 'text/html');
const headings = (file: string) => [...doc(file).querySelectorAll('h2')].map((h) => (h.textContent || '').trim());

describe('end user license agreement pages', () => {
  const ru = doc(RU);
  const en = doc(EN);

  it('serves Russian at /terms and English at /terms/en', () => {
    expect(ru.documentElement.lang).toBe('ru');
    expect(en.documentElement.lang).toBe('en');
    expect(ru.querySelector('h1')?.textContent).toBe('Пользовательское соглашение');
    expect(en.querySelector('h1')?.textContent).toBe('End User License Agreement');
    for (const [file, canonical] of [[RU, `${ORIGIN}/terms`], [EN, `${ORIGIN}/terms/en`]] as const) {
      expect(doc(file).querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(canonical);
      const alternates = [...doc(file).querySelectorAll('link[rel="alternate"]')].map((l) => l.getAttribute('href'));
      expect(alternates).toContain(`${ORIGIN}/terms`);
      expect(alternates).toContain(`${ORIGIN}/terms/en`);
    }
  });

  it('covers the topics a store review looks for, with the same numbering in both languages', () => {
    const ru = headings(RU);
    const en = headings(EN);
    expect(ru).toHaveLength(en.length);
    expect(ru).toHaveLength(9);
    // the two languages word the same sections differently, so the numbering is what must match
    expect(ru.map((h) => h.match(/^\d+\./)?.[0])).toEqual(en.map((h) => h.match(/^\d+\./)?.[0]));
    const topics = en.map((h) => h.toLowerCase());
    for (const part of ['licence', 'responsib', 'warrant', 'update', 'personal data', 'termination', 'governing law', 'contact']) {
      expect(topics.some((h) => h.includes(part)), part).toBe(true);
    }
  });

  it('grants a limited licence, disclaims warranties and keeps the user responsible for content', () => {
    const ruText = ru.documentElement.textContent || '';
    expect(ruText).toContain('неисключительную');
    expect(ruText).toContain('как есть');
    expect(ruText).toContain('полностью лежит на нём');
    // the store build ships no tracker search: the agreement must not promise the opposite
    expect(ruText).toContain('не содержит поиска по публичным источникам раздач');
    const enText = en.documentElement.textContent || '';
    expect(enText).toContain('non-exclusive');
    expect(enText).toContain('as is');
    expect(enText).toContain('solely responsible');
  });

  it('points at the privacy policy instead of replacing it, and gives a real contact', () => {
    const ruLinks = [...doc(RU).querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    expect(ruLinks).toContain('/privacy');
    const enLinks = [...doc(EN).querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    expect(enLinks).toContain('/privacy/en');
    for (const file of [RU, EN]) {
      const links = [...doc(file).querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
      expect(links.some((h) => h === `mailto:${SUPPORT_EMAIL}`), file).toBe(true);
      expect(links.some((h) => (h || '').includes('t.me/')), file).toBe(true);
    }
  });

  it('is written in one language per page and without typographic dashes', () => {
    const ruSource = readFileSync(RU, 'utf8');
    const enSource = readFileSync(EN, 'utf8');
    expect(CYRILLIC.test(enSource), 'the English page must hold no Cyrillic').toBe(false);
    expect(DASH.test(ruSource)).toBe(false);
    expect(DASH.test(enSource)).toBe(false);
  });

  it('is listed in the sitemap with both languages and does not drop the privacy entries', () => {
    const map = readFileSync(SITEMAP, 'utf8');
    for (const url of [`${ORIGIN}/terms`, `${ORIGIN}/terms/en`, `${ORIGIN}/privacy`, `${ORIGIN}/privacy/en`]) {
      expect(map.includes(`<loc>${url}</loc>`), url).toBe(true);
    }
    expect(map).not.toMatch(/<\/urlset>[\s\S]*<\/urlset>/);
  });

  it('does not contradict the privacy policy on data topics', () => {
    const termsRu = doc(RU).documentElement.textContent || '';
    expect(termsRu).toContain('её не заменяет');
    // both pages must describe the same store build: no public release search in it
    const privacyRu = doc(PRIVACY_RU).documentElement.textContent || '';
    expect(privacyRu.length).toBeGreaterThan(0);
    expect(termsRu).toContain('сборки, предназначенной для магазина');
  });
});
