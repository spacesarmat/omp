import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SITE = 'ops/vps/site';
const ORIGIN = 'https://omp-player.online';
const PAGES = [
  { file: `${SITE}/index.html`, url: `${ORIGIN}/`, lang: 'ru', locale: 'ru_RU' },
  { file: `${SITE}/en/index.html`, url: `${ORIGIN}/en/`, lang: 'en', locale: 'en_US' },
  { file: `${SITE}/uk/index.html`, url: `${ORIGIN}/uk/`, lang: 'uk', locale: 'uk_UA' },
  { file: `${SITE}/be/index.html`, url: `${ORIGIN}/be/`, lang: 'be', locale: 'be_BY' },
  { file: `${SITE}/kk/index.html`, url: `${ORIGIN}/kk/`, lang: 'kk', locale: 'kk_KZ' },
  { file: `${SITE}/ky/index.html`, url: `${ORIGIN}/ky/`, lang: 'ky', locale: 'ky_KG' },
  { file: `${SITE}/uz/index.html`, url: `${ORIGIN}/uz/`, lang: 'uz', locale: 'uz_UZ' },
  { file: `${SITE}/tg/index.html`, url: `${ORIGIN}/tg/`, lang: 'tg', locale: 'tg_TJ' },
  { file: `${SITE}/tk/index.html`, url: `${ORIGIN}/tk/`, lang: 'tk', locale: 'tk_TM' },
  { file: `${SITE}/hy/index.html`, url: `${ORIGIN}/hy/`, lang: 'hy', locale: 'hy_AM' },
  { file: `${SITE}/az/index.html`, url: `${ORIGIN}/az/`, lang: 'az', locale: 'az_AZ' },
  { file: `${SITE}/ka/index.html`, url: `${ORIGIN}/ka/`, lang: 'ka', locale: 'ka_GE' },
  { file: `${SITE}/ro/index.html`, url: `${ORIGIN}/ro/`, lang: 'ro', locale: 'ro_RO' },
];
const LANGS = PAGES.map((p) => p.lang);
const CYRILLIC = /\p{Script=Cyrillic}/u;

const doc = (file: string) => new DOMParser().parseFromString(readFileSync(file, 'utf8'), 'text/html');
const meta = (d: Document, sel: string) => d.querySelector(sel)?.getAttribute('content') ?? '';

/** Width and height from the first JPEG SOF marker. */
function jpegSize(buf: Buffer) {
  let i = 2;
  while (i < buf.length) {
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

describe('landing SEO', () => {
  it('has a short keyword title and description, keywords, canonical and robots on both pages', () => {
    for (const p of PAGES) {
      const d = doc(p.file);
      expect(d.documentElement.lang).toBe(p.lang);
      expect(d.title).toMatch(/TorrServer/);
      expect(d.title).toMatch(/LG webOS/);
      expect(d.title.length).toBeLessThanOrEqual(65);
      const description = meta(d, 'meta[name="description"]');
      expect(description).toMatch(/TorrServer/);
      expect(description.length).toBeGreaterThanOrEqual(120);
      expect(description.length).toBeLessThanOrEqual(160);
      const keywords = meta(d, 'meta[name="keywords"]').split(',').map((k) => k.trim());
      expect(keywords.length).toBeGreaterThanOrEqual(8);
      expect(keywords.length).toBeLessThanOrEqual(20);
      expect(keywords).toContain('TorrServer');
      expect(d.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
      expect(d.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(p.url);
      expect(meta(d, 'meta[name="robots"]')).toMatch(/^index, follow/);
      expect(d.querySelectorAll('h1')).toHaveLength(1);
    }
    const en = doc(PAGES[1].file);
    for (const value of [en.title, meta(en, 'meta[name="keywords"]'), meta(en, 'meta[name="description"]')]) {
      expect(value).not.toMatch(CYRILLIC);
    }
  });

  it('shares an existing 1200x630 Open Graph image with matching OG and Twitter tags', () => {
    const size = jpegSize(readFileSync(`${SITE}/assets/og-image.jpg`));
    expect(size).toEqual({ width: 1200, height: 630 });
    for (const p of PAGES) {
      const d = doc(p.file);
      expect(meta(d, 'meta[property="og:url"]')).toBe(p.url);
      expect(meta(d, 'meta[property="og:locale"]')).toBe(p.locale);
      expect(meta(d, 'meta[property="og:title"]')).toBe(d.title);
      expect(meta(d, 'meta[property="og:description"]')).toBe(meta(d, 'meta[name="description"]'));
      expect(meta(d, 'meta[property="og:image"]')).toBe(`${ORIGIN}/assets/og-image.jpg`);
      expect(meta(d, 'meta[name="twitter:card"]')).toBe('summary_large_image');
      expect(meta(d, 'meta[name="twitter:image"]')).toBe(`${ORIGIN}/assets/og-image.jpg`);
    }
  });

  it('describes the app as a free SoftwareApplication in JSON-LD', () => {
    for (const p of PAGES) {
      const blocks = [...doc(p.file).querySelectorAll('script[type="application/ld+json"]')];
      expect(blocks).toHaveLength(1);
      const data = JSON.parse(blocks[0].textContent || '');
      expect(data['@type']).toBe('SoftwareApplication');
      expect(data.name).toBe('OMP');
      expect(data.url).toBe(p.url);
      expect(data.image).toBe(`${ORIGIN}/assets/og-image.jpg`);
      expect(data.operatingSystem).toContain('LG webOS 4.0+');
      expect(data.operatingSystem).toContain('Android TV');
      expect(data.offers).toEqual({ '@type': 'Offer', price: '0', priceCurrency: 'RUB' });
      expect(data).not.toHaveProperty('aggregateRating');
    }
  });

  it('gives every image an alt and keeps the same FAQ on both pages', () => {
    const counts = PAGES.map((p) => {
      const d = doc(p.file);
      for (const img of d.querySelectorAll('img')) expect(img.hasAttribute('alt')).toBe(true);
      const summaries = [...d.querySelectorAll('#faq details summary h3')];
      for (const s of summaries) expect(s.closest('details')?.querySelector('p')?.textContent?.trim()).toBeTruthy();
      return summaries.length;
    });
    expect(counts[0]).toBeGreaterThanOrEqual(4);
    expect(counts[1]).toBe(counts[0]);
  });

  it('keeps 404.html out of the index for everyone, with a Yandex group that adds Clean-param', () => {
    const robots = readFileSync(`${SITE}/robots.txt`, 'utf8');
    const groups = robots
      .split(/\n(?=User-agent:)/)
      .map((g) => g.split('\n').filter((l) => l && !l.startsWith('#') && !l.startsWith('Sitemap:')));
    expect(groups.map((g) => g[0])).toEqual(['User-agent: *', 'User-agent: Yandex']);
    const [all, yandex] = groups;
    expect(all).toEqual(['User-agent: *', 'Allow: /', 'Disallow: /404.html']);
    // Yandex ignores the * group when its own exists, so the same rules repeat.
    expect(yandex.slice(1, 3)).toEqual(all.slice(1));
    expect(yandex[3]).toBe('Clean-param: utm_source&utm_medium&utm_campaign&utm_content&utm_term /');
    expect(yandex).toHaveLength(4);
    expect(robots.match(/^Sitemap: /gm)).toHaveLength(1);
    expect(robots.match(/^Clean-param: /gm)).toHaveLength(1);
  });

  it('links stable desktop downloads and states the processor and macOS quarantine steps', () => {
    const base = 'https://github.com/spacesarmat/omp/releases/download/v0.30.0/';
    const files = [
      base + 'OMP-0.30.0-setup.exe',
      base + 'OMP-0.30.0-portable.exe',
      base + 'OMP-0.30.0-macos-arm64.dmg',
      base + 'OMP-0.30.0-macos-x64.dmg',
      base + 'OMP-0.30.0-linux-x64.AppImage',
      base + 'OMP-0.30.0-linux-x64.deb',
    ];
    for (const p of PAGES) {
      const d = doc(p.file);
      const html = d.documentElement.outerHTML;
      expect(html).not.toContain('desktop-0.20.12');
      expect(html).not.toContain('github.io/omp');
      expect(html.toLowerCase()).not.toMatch(/бета|\(beta\)|beta channel|beta release/);
      for (const href of files) expect(d.querySelectorAll(`a[href="${href}"]`).length).toBeGreaterThanOrEqual(2);
      expect(d.querySelector('[data-download="desktop-windows"][data-asset="portable"]')).not.toBeNull();
      expect(d.querySelector('[data-download="desktop-macos"][data-asset="arm64"]')).not.toBeNull();
      expect(d.querySelector('[data-download="desktop-macos"][data-asset="x64"]')).not.toBeNull();
      expect(d.querySelector('[data-download="desktop-linux"][data-asset="appimage"]')).not.toBeNull();
      expect(d.querySelector('[data-download="desktop-linux"][data-asset="deb"]')).not.toBeNull();
      expect(d.querySelector('script[src^="/desktop-downloads.js"]')).not.toBeNull();

      const card = [...d.querySelectorAll('article h3')].find((h) => h.textContent?.startsWith('Windows'));
      expect(card?.parentElement?.textContent).toContain('x86_64-v3');
      const installFaq = [...d.querySelectorAll('#faq details')].find((details) =>
        details.querySelector('[data-download="desktop-windows"]:not([data-asset])'),
      );
      expect(installFaq?.textContent).toContain('xattr -d com.apple.quarantine "/Applications/OMP.app"');
      expect(installFaq?.querySelector('[data-download="desktop-windows"]:not([data-asset])')).not.toBeNull();
    }
  });

  it('points robots.txt at a sitemap that lists both pages with hreflang', () => {
    const robots = readFileSync(`${SITE}/robots.txt`, 'utf8');
    expect(robots).toMatch(/^User-agent: \*$/m);
    expect(robots).not.toMatch(/^Disallow: \/\s*$/m);
    expect(robots).toMatch(new RegExp(`^Sitemap: ${ORIGIN}/sitemap.xml$`, 'm'));
    const sitemap = new DOMParser().parseFromString(readFileSync(`${SITE}/sitemap.xml`, 'utf8'), 'application/xml');
    expect(sitemap.querySelector('parsererror')).toBeNull();
    const locs = [...sitemap.getElementsByTagName('loc')].map((n) => n.textContent);
    expect(locs).toEqual([
      ...PAGES.map((p) => p.url),
      `${ORIGIN}/privacy`,
      `${ORIGIN}/privacy/en`,
      `${ORIGIN}/terms`,
      `${ORIGIN}/terms/en`,
    ]);
    const homeAlts = [...LANGS.map((l) => `${l} ${l === 'ru' ? ORIGIN + '/' : ORIGIN + '/' + l + '/'}`), `x-default ${ORIGIN}/`];
    const legalAlts = (name) => [`ru ${ORIGIN}/${name}`, `en ${ORIGIN}/${name}/en`, `x-default ${ORIGIN}/${name}`];
    for (const url of sitemap.getElementsByTagName('url')) {
      const loc = url.getElementsByTagName('loc')[0]?.textContent ?? '';
      const alts = [...url.getElementsByTagName('xhtml:link')].map((l) => `${l.getAttribute('hreflang')} ${l.getAttribute('href')}`);
      const want = loc.includes('/privacy') ? legalAlts('privacy') : loc.includes('/terms') ? legalAlts('terms') : homeAlts;
      expect(alts).toEqual(want);
    }
  });
});
