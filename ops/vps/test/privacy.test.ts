import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ORIGIN = 'https://omp-player.online';
const RU = 'ops/vps/site/privacy/index.html';
const EN = 'ops/vps/site/privacy/en/index.html';
const HOME_RU = 'ops/vps/site/index.html';
const HOME_EN = 'ops/vps/site/en/index.html';
const CYRILLIC = /\p{Script=Cyrillic}/u;
const DASH = /[\u2013\u2014]/;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SUPPORT_EMAIL = 'ompplayerandroid@gmail.com';

const doc = (file: string) => new DOMParser().parseFromString(readFileSync(file, 'utf8'), 'text/html');

function hrefs(file: string) {
  return new Set([...doc(file).querySelectorAll('a[href]')].map((a) => a.getAttribute('href')));
}

describe('privacy policy pages', () => {
  const ru = doc(RU);
  const en = doc(EN);
  const published = new Set([...hrefs(HOME_RU), ...hrefs(HOME_EN)]);

  it('serves Russian at /privacy and English at /privacy/en with a language switch', () => {
    expect(ru.documentElement.lang).toBe('ru');
    expect(en.documentElement.lang).toBe('en');
    expect(ru.querySelectorAll('h1')).toHaveLength(1);
    expect(en.querySelectorAll('h1')).toHaveLength(1);
    expect(ru.querySelector('h1')?.textContent).toBe('Политика конфиденциальности');
    expect(en.querySelector('h1')?.textContent).toBe('Privacy policy');
    expect(ru.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${ORIGIN}/privacy`);
    expect(en.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${ORIGIN}/privacy/en`);
    for (const page of [ru, en]) {
      const alts = [...page.querySelectorAll('link[rel="alternate"]')].map(
        (link) => `${link.getAttribute('hreflang')} ${link.getAttribute('href')}`,
      );
      expect(alts).toEqual([`ru ${ORIGIN}/privacy`, `en ${ORIGIN}/privacy/en`, `x-default ${ORIGIN}/privacy`]);
      expect(page.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    }
    expect(ru.querySelector('.lang-switch a[aria-current="page"]')?.getAttribute('href')).toBe('/privacy');
    expect(en.querySelector('.lang-switch a[aria-current="page"]')?.getAttribute('href')).toBe('/privacy/en');
    expect(ru.querySelector('.lang-switch a[hreflang="en"]')?.getAttribute('href')).toBe('/privacy/en');
    expect(en.querySelector('.lang-switch a[hreflang="ru"]')?.getAttribute('href')).toBe('/privacy');
  });

  it('keeps the English page free of Cyrillic and both pages free of dashes', () => {
    expect(en.documentElement.outerHTML).not.toMatch(CYRILLIC);
    for (const file of [RU, EN, 'docs/lg-store-submission/privacy-policy.md']) {
      const text = readFileSync(file, 'utf8');
      const found = [...text.matchAll(new RegExp(EMAIL.source, 'gi'))].map((m) => m[0]);
      expect(text).not.toMatch(DASH);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((address) => address === SUPPORT_EMAIL)).toBe(true);
    }
  });

  it('states the eleven policy topics and a support block that reuses footer contacts', () => {
    expect([...ru.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
      '1. Ваши медиа остаются в вашей сети',
      '2. Диагностика и отчёты о сбоях',
      '3. Метаданные (TMDB)',
      '4. Аккаунт не требуется',
      '5. Реклама в приложении для телефона',
      '6. Категории данных, цели и сроки обработки',
      '7. Как удалить свои данные',
      '8. Что мы не собираем',
      '9. Дети',
      '10. Изменения',
      '11. Поддержка',
    ]);
    expect([...en.querySelectorAll('h2')].map((h) => h.textContent)).toEqual([
      '1. Your media stay on your network',
      '2. Diagnostics and crash reports',
      '3. Metadata (TMDB)',
      '4. No account required',
      '5. Advertising in the phone app',
      '6. Data categories, purposes and retention',
      '7. How to delete your data',
      '8. Data we do not collect',
      '9. Children',
      '10. Changes',
      '11. Support',
    ]);
    for (const page of [ru, en]) {
      const support = [...page.querySelectorAll('#support a')].map((a) => a.getAttribute('href'));
      expect(support).toContain(`mailto:${SUPPORT_EMAIL}`);
      for (const href of support) {
        if (href === `mailto:${SUPPORT_EMAIL}`) continue;
        expect(published.has(href)).toBe(true);
      }
      expect(page.documentElement.outerHTML).not.toMatch(/указать контакт|placeholder|TODO|черновик|\[draft\]/i);
      expect(page.documentElement.outerHTML).not.toContain('app.js');
      for (const m of page.documentElement.outerHTML.matchAll(/(?:src|href)="([^"]+)"/g)) {
        const href = m[1];
        expect(href === `mailto:${SUPPORT_EMAIL}` || /^(\/|https:\/\/|#)/.test(href), href).toBe(true);
      }
    }
  });

  it('discloses categories, purposes and retention terms in a table, not in general words', () => {
    for (const page of [ru, en]) {
      const table = page.querySelector('table.legal-table');
      expect(table).not.toBeNull();
      const heads = [...(table as Element).querySelectorAll('thead th')].map((th) => (th.textContent || '').trim());
      expect(heads).toHaveLength(4);
      const rows = [...(table as Element).querySelectorAll('tbody tr')];
      expect(rows.length).toBeGreaterThanOrEqual(6);
      // a row with an empty cell does not disclose anything: the store asks for a purpose and a term per category
      for (const tr of rows) {
        const cells = [...tr.querySelectorAll('td')];
        expect(cells).toHaveLength(4);
        for (const td of cells) expect((td.textContent || '').trim().length).toBeGreaterThan(0);
      }
      // what the developer server keeps must carry a concrete limit (days or a ring size); rows about the user's
      // own device or a third-party policy are allowed to point elsewhere
      const onServer = rows.filter((tr) => /(сервер разработчика|developer server)/i.test(tr.textContent || ''));
      expect(onServer.length).toBeGreaterThanOrEqual(6);
      for (const tr of onServer) expect(/\d/.test(tr.textContent || ''), (tr.textContent || '').slice(0, 40)).toBe(true);
      const dated = rows.filter((tr) => /\d+\s*(?:день|дней|суток|day|days)/i.test(tr.textContent || '')).length;
      expect(dated).toBeGreaterThanOrEqual(4);
      // the server copy of playback positions really exists (pushProgress sends it to /v1/progress), so the table
      // must name it: a policy that says the opposite is what the store rejected
      expect(rows.some((tr) => /(позиц|position|progress)/i.test(tr.textContent || '') && /(синхрониза|sync)/i.test(tr.textContent || ''))).toBe(true);
      expect(page.documentElement.outerHTML).not.toMatch(/на серверах разработчика не хранится|never stored on developer servers/i);
    }
  });

  it('names a way to delete the data from the deletion section itself', () => {
    for (const page of [ru, en]) {
      const heading = [...page.querySelectorAll('h2')].filter((h) => /удалить|delete/i.test(h.textContent || ''))[0];
      expect(heading).toBeDefined();
      const hrefs: string[] = [];
      let node = heading?.nextElementSibling;
      while (node && node.tagName !== 'H2') {
        for (const a of [...node.querySelectorAll('a')]) hrefs.push(a.getAttribute('href') || '');
        node = node.nextElementSibling;
      }
      expect(hrefs.some((h) => h.includes('mailto:'))).toBe(true);
      expect(hrefs.some((h) => h.includes('t.me/OMPBILLINGBOT'))).toBe(true);
      // RuStore п. 5.4: the policy must point at the in-app action, not only at writing to the developer
      const whole = page.body?.textContent || '';
      expect(/Настройки → Аккаунт|Settings → Account/.test(whole), 'in-app path').toBe(true);
      expect(/пять лет|five years/.test(whole), 'payment retention term').toBe(true);
    }
  });

  it('links the policy from each landing footer in that page language', () => {
    expect(doc(HOME_RU).querySelector('nav[aria-label="Проект"] a[href="/privacy"]')?.textContent).toBe(
      'Политика конфиденциальности',
    );
    expect(doc(HOME_EN).querySelector('nav[aria-label="Project"] a[href="/privacy/en"]')?.textContent).toBe(
      'Privacy policy',
    );
    expect(readFileSync('docs/lg-store-submission/README.md', 'utf8')).toContain(`${ORIGIN}/privacy`);
    expect(readFileSync('docs/lg-store-submission/README.md', 'utf8')).toContain(`${ORIGIN}/privacy/en`);
  });
});
