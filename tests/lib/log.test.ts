import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  scrub,
  log,
  logEntries,
  clearLog,
  flushLog,
  reloadLog,
  sanitizeLog,
  mergeEntries,
  formatLog,
  githubIssueUrl,
  parseUserAgent,
  baseName,
  installErrorHooks,
  reportLine,
  targetLabel,
  LOG_MAX,
  LOG_AGG_MS,
  LOG_TEXT_MAX,
  LOG_KEY,
  ISSUE_URL_MAX,
  logCopiedNote,
  type LogInfo,
} from '../../src/lib/log';
import { saveJson } from '../../src/store/storage';

const info: LogInfo = { version: '0.14.0', platform: 'Телефон', android: '14', model: 'Pixel 7', webview: '129' };

beforeEach(() => {
  localStorage.clear();
  clearLog();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('scrub', () => {
  it('keeps scheme and site kind of URLs, drops path and query', () => {
    expect(scrub('GET http://192.168.1.5:8090/torrents?link=abc&x=1 failed')).toBe('GET http://сервер failed');
    expect(scrub('https://my.home.example/api/search?query=Title')).toBe('https://сервер');
    expect(scrub('https://rutracker.org/forum/viewtopic.php?t=1')).toBe('https://rutracker');
    expect(scrub('https://rutor.info/search/Foo')).toBe('https://rutor');
    expect(scrub('http://user:pw@nnmclub.to/x')).toBe('http://nnmclub');
  });
  it('replaces IPs, hashes, magnets, e-mails', () => {
    expect(scrub('нет ответа от 10.0.0.7:5555')).toBe('нет ответа от IP');
    expect(scrub('hash ' + 'a'.repeat(40) + ' ok')).toBe('hash hash ok');
    expect(scrub('open magnet:?xt=urn:btih:' + 'b'.repeat(40) + '&dn=Some+Title&tr=udp://t.example:80 done')).toBe('open magnet done');
    expect(scrub('писал me.name+x@mail.example.com вчера')).toBe('писал e-mail вчера');
  });
  it('keeps versions and plain text', () => {
    expect(scrub('Запуск OMP 0.14.0 · Android 14 · WebView 129')).toBe('Запуск OMP 0.14.0 · Android 14 · WebView 129');
  });
  it('hides secrets', () => {
    expect(scrub('form login=ivan&password=hunter2')).toBe('form login=***&password=***');
    expect(scrub('token=abc.def user=bob passwd=x')).toBe('token=*** user=*** passwd=***');
  });
  it('collapses whitespace and caps the length', () => {
    expect(scrub('a\n\n b\t c')).toBe('a b c');
    expect(scrub('x'.repeat(1000)).length).toBe(LOG_TEXT_MAX);
  });
  it('never throws on odd input', () => {
    expect(scrub(undefined as unknown as string)).toBe('');
    expect(scrub(null as unknown as string)).toBe('');
  });
});

describe('ring buffer and storage', () => {
  it('keeps the last LOG_MAX entries', () => {
    for (let i = 0; i < LOG_MAX + 25; i++) log('info', 'app', 'запись ' + i);
    const list = logEntries();
    expect(list.length).toBe(LOG_MAX);
    expect(list[0].x).toBe('запись 25');
    expect(list[LOG_MAX - 1].x).toBe('запись ' + (LOG_MAX + 24));
  });
  it('scrubs on write', () => {
    log('error', 'server', 'http://10.0.0.1:8090/x?a=1');
    expect(logEntries()[0].x).toBe('http://сервер');
  });
  it('folds repeats into one counted line and starts a new one after the window', () => {
    vi.useFakeTimers();
    log('error', 'server', 'нет ответа');
    log('error', 'server', 'нет ответа');
    log('info', 'app', 'другое');
    vi.advanceTimersByTime(31000);
    log('error', 'server', 'нет ответа');
    const list = logEntries();
    expect(list.map((e) => e.x)).toEqual(['нет ответа', 'другое']);
    expect(list[0].n).toBe(3);
    expect(list[0].u).toBeGreaterThan(list[0].t);
    expect(formatLog(info)).toContain('нет ответа (x3)');
    vi.advanceTimersByTime(LOG_AGG_MS + 1000);
    log('error', 'server', 'нет ответа');
    expect(logEntries().length).toBe(3);
    expect(logEntries()[2].n === undefined).toBe(true);
  });
  it('keeps one row for a failure that continues between other rows', () => {
    vi.useFakeTimers();
    log('error', 'server', 'А падает');
    vi.advanceTimersByTime(60000);
    log('info', 'app', 'Б между ними');
    vi.advanceTimersByTime(180000);
    log('error', 'server', 'А падает');
    vi.advanceTimersByTime(180000);
    log('error', 'server', 'А падает');
    const a = logEntries().filter((e) => e.x === 'А падает');
    // rows are ordered by their first occurrence: the older A sits behind the out-of-window Б
    expect(a.length).toBe(1);
    expect(a[0].n).toBe(3);
  });
  it('folds a stored flood on read and sums the counts of two pages', () => {
    const base = 1_800_000_000_000;
    const many = [];
    for (let i = 0; i < 120; i++) many.push({ t: base + i * 1000, l: 'warn', a: 'server', x: 'опрос не удался' });
    const folded = sanitizeLog(many);
    expect(folded.length).toBe(1);
    expect(folded[0].n).toBe(120);
    expect(folded[0].t).toBe(base);
    expect(folded[0].u).toBe(base + 119000);
    const merged = mergeEntries(
      [{ t: base, l: 'warn', a: 'server', x: 'опрос не удался', n: 4 }],
      [{ t: base + 1000, l: 'warn', a: 'server', x: 'опрос не удался', n: 3 }],
    );
    expect(merged.length).toBe(1);
    expect(merged[0].n).toBe(7);
    const groups = mergeEntries(
      [{ t: base, l: 'warn', a: 'server', x: 'a', n: 2, u: base + 60000 }],
      [{ t: base + 120000, l: 'warn', a: 'server', x: 'a', n: 3, u: base + 240000 }],
    );
    expect(groups.length).toBe(1);
    expect(groups[0].n).toBe(5);
    expect(groups[0].u).toBe(base + 240000);
    // a run longer than the window still continues the earlier one: the gap is measured to its start
    const long = mergeEntries(
      [{ t: base, l: 'warn', a: 'server', x: 'a', n: 2, u: base + 60000 }],
      [{ t: base + 120000, l: 'warn', a: 'server', x: 'a', n: 9, u: base + 600000 }],
    );
    expect(long.length).toBe(1);
    expect(long[0].n).toBe(11);
    expect(long[0].u).toBe(base + 600000);
    // an occurrence one page still carries on its own, inside the run the other page already folded
    const stale = mergeEntries(
      [{ t: base, l: 'warn', a: 'server', x: 'a', n: 3, u: base + 180000 }],
      [{ t: base + 60000, l: 'warn', a: 'server', x: 'a' }],
    );
    expect(stale.length).toBe(1);
    expect(stale[0].n).toBe(3);
    // groups that overlap but do not fit inside each other are joined, not thrown away
    const overlap = mergeEntries(
      [{ t: base, l: 'warn', a: 'server', x: 'a', n: 2, u: base + 240000 }],
      [{ t: base + 120000, l: 'warn', a: 'server', x: 'a', n: 2, u: base + 360000 }],
    );
    expect(overlap.length).toBe(1);
    expect(overlap[0].n).toBe(4);
    expect(overlap[0].u).toBe(base + 360000);
    // outside the window the same text starts its own run again
    expect(
      mergeEntries(
        [{ t: base, l: 'warn', a: 'server', x: 'a' }],
        [{ t: base + LOG_AGG_MS + 60000, l: 'warn', a: 'server', x: 'a' }],
      ).length,
    ).toBe(2);
  });
  it('does not count a saved snapshot as a new occurrence', () => {
    vi.useFakeTimers();
    log('warn', 'server', 'опрос не удался');
    flushLog();
    flushLog();
    reloadLog();
    flushLog();
    reloadLog();
    const list = logEntries();
    expect(list.length).toBe(1);
    expect(list[0].n || 1).toBe(1);
    // a second page that really logged the same text at another moment still adds up
    const both = mergeEntries(list, [{ t: Date.now() + 1000, l: 'warn', a: 'server', x: 'опрос не удался' }]);
    expect(both.length).toBe(1);
    expect(both[0].n || 1).toBe(2);
  });
  it('saves debounced and reloads', () => {
    vi.useFakeTimers();
    localStorage.clear();
    log('warn', 'tv', 'ТВ не ответил');
    expect(localStorage.getItem(LOG_KEY)).toBeNull();
    vi.advanceTimersByTime(1100);
    expect(JSON.parse(localStorage.getItem(LOG_KEY)!).length).toBe(1);
    log('info', 'app', 'второй');
    flushLog();
    reloadLog();
    expect(logEntries().map((e) => e.x)).toEqual(['ТВ не ответил', 'второй']);
  });
  it('clear empties storage', () => {
    log('info', 'app', 'x');
    flushLog();
    clearLog();
    expect(logEntries()).toEqual([]);
    expect(JSON.parse(localStorage.getItem(LOG_KEY)!)).toEqual([]);
  });
  it('sanitizer drops malformed entries and scrubs old texts', () => {
    const out = sanitizeLog([
      { t: 1, l: 'info', a: 'app', x: 'ok' },
      { t: 2, l: 'fatal', a: 'app', x: 'bad level' },
      { t: 3, l: 'info', a: 'nope', x: 'bad area' },
      { t: 'x', l: 'info', a: 'app', x: 'bad time' },
      { t: 4, l: 'error', a: 'search', x: 'http://1.2.3.4/p?q=1' },
      null,
      'str',
    ]);
    expect(out.map((e) => e.x)).toEqual(['ok', 'http://сервер']);
    expect(sanitizeLog('nope')).toEqual([]);
    expect(sanitizeLog(Array.from({ length: LOG_MAX + 3 }, (_, i) => ({ t: i + 1, l: 'info', a: 'app', x: 'n' + i }))).length).toBe(LOG_MAX);
  });
  it('bad stored value falls back to an empty log', () => {
    localStorage.setItem(LOG_KEY, '{oops');
    reloadLog();
    expect(logEntries()).toEqual([]);
  });
  it('log() ignores bad level or area', () => {
    log('loud' as never, 'app', 'x');
    log('info', 'nowhere' as never, 'x');
    expect(logEntries()).toEqual([]);
  });
});

describe('format and GitHub URL', () => {
  it('formats a header and lines', () => {
    log('error', 'search', 'rutracker: сайт закрыт');
    const text = formatLog(info);
    expect(text).toContain('OMP: 0.14.0');
    expect(text).toContain('Android: 14');
    expect(text).toContain('Модель: Pixel 7');
    expect(text).toContain('WebView: 129');
    expect(text).toContain('Записей: 1');
    expect(text).toMatch(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d ОШИБКА поиск: rutracker: сайт закрыт/);
  });
  it('omits unknown device fields', () => {
    const text = formatLog({ version: '1', platform: 'Android TV' });
    expect(text).not.toContain('Android:');
    expect(text).not.toContain('WebView');
  });
  it('builds the new-issue URL with the title, the device and the last errors', () => {
    for (let i = 0; i < 3; i++) log('error', 'server', 'сбой ' + i);
    log('info', 'app', 'инфо не в отчёте');
    const url = githubIssueUrl(info);
    expect(url.indexOf('https://github.com/spacesarmat/omp/issues/new?title=')).toBe(0);
    const q = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    expect(q.get('title')).toBe('Ошибка в OMP 0.14.0');
    const body = q.get('body')!;
    expect(body).toContain('0.14.0');
    expect(body).toContain('Pixel 7');
    expect(body).toContain('Что случилось:');
    expect(body).toContain('сбой 0');
    expect(body).toContain('сбой 2');
    expect(body).not.toContain('инфо не в отчёте');
    expect(body).not.toContain(logCopiedNote());
    // fully percent-encoded: ASCII only, no spaces or raw newlines
    expect(/^[\x21-\x7e]+$/.test(url)).toBe(true);
  });
  it('keeps an error that is still repeating from its old row', () => {
    vi.useFakeTimers();
    log('error', 'server', 'повторяется до сих пор');
    for (let i = 0; i < 35; i++) {
      vi.advanceTimersByTime(1000);
      log('error', 'search', 'заполнитель ' + i);
    }
    vi.advanceTimersByTime(2000);
    log('error', 'server', 'повторяется до сих пор');
    const body = new URLSearchParams(githubIssueUrl(info).split('?')[1]).get('body')!;
    // the repeat folded into the first row of the ring: by position it sits behind 35 newer errors
    expect(body).toContain('повторяется до сих пор');
    expect(body).toContain('(x2)');
  });
  it('caps at 30 error lines and stays under the URL limit with a note', () => {
    vi.useFakeTimers();
    for (let i = 0; i < 100; i++) {
      vi.advanceTimersByTime(1);
      log('error', 'server', ('сбой ' + i + ' ').repeat(40));
    }
    const url = githubIssueUrl(info);
    expect(url.length).toBeLessThanOrEqual(ISSUE_URL_MAX);
    const body = new URLSearchParams(url.slice(url.indexOf('?') + 1)).get('body')!;
    expect(body).toContain(logCopiedNote());
    expect(body).toContain('сбой 99');
    expect(body).not.toContain('сбой 0 ');
  });
  it('without errors only the note', () => {
    log('info', 'app', 'x');
    const body = new URLSearchParams(githubIssueUrl(info).split('?')[1]).get('body')!;
    expect(body).toContain(logCopiedNote());
    expect(body).not.toContain('Последние ошибки');
  });
});

describe('target label and report line', () => {
  it('names the built-in server, keeps a known site and tags the rest without an address', () => {
    expect(targetLabel('http://127.0.0.1:8090/torrents')).toBe('встроенный');
    expect(targetLabel('http://localhost:8090/x')).toBe('встроенный');
    expect(targetLabel('http://[::1]:8090/x')).toBe('встроенный');
    expect(targetLabel('https://rutracker.org/forum/viewtopic.php?t=1')).toBe('rutracker');
    expect(targetLabel('https://api.github.com/repos/x/releases')).toBe('github');
    const lan = targetLabel('http://192.168.1.5:8090/torrents?link=magnet');
    expect(lan).toMatch(/^сервер [0-9a-f]{4}$/);
    expect(lan).not.toContain('192.168');
    expect(lan).toBe(targetLabel('http://192.168.1.5:8090/other/path'));
    expect(targetLabel('http://192.168.1.9:8090/x')).not.toBe(lan);
    expect(targetLabel('нет адреса')).toBe('адрес');
    expect(targetLabel(null)).toBe('адрес');
  });
  it('keeps one tag per server when storage cannot save the salt', async () => {
    // a blocked or full localStorage makes saveJson swallow the write; without a cached salt every call
    // would invent a new tag and the repeated failures of one server would flood the log again
    localStorage.clear();
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    vi.resetModules();
    const fresh = await import('../../src/lib/log');
    const first = fresh.targetLabel('http://192.168.1.5:8090/a');
    for (let i = 0; i < 20; i++) expect(fresh.targetLabel('http://192.168.1.5:8090/p' + i)).toBe(first);
    expect(first).toMatch(/^сервер [0-9a-f]{4}$/);
    spy.mockRestore();
    vi.resetModules();
  });
  it('writes a report line with time, level, area and the repeat counter', () => {
    const t0 = Date.parse('2026-12-02T09:14:03');
    expect(reportLine({ t: t0, l: 'warn', a: 'tv', x: 'LG: Телевизор не отвечает' })).toBe('12-02 09:14 warn tv LG: Телевизор не отвечает');
    expect(reportLine({ t: t0, l: 'error', a: 'server', x: 'нет ответа', n: 84, u: t0 + 40 * 60000 })).toBe('12-02 09:14-09:54 error server нет ответа (x84)');
  });
});

describe('helpers', () => {
  it('parses the user agent', () => {
    const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UP1A.1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36';
    expect(parseUserAgent(ua)).toEqual({ android: '14', model: 'Pixel 7', webview: '129' });
    expect(parseUserAgent('Mozilla/5.0 (Linux; Android 10; K) Chrome/110.0.0.0')).toEqual({ android: '10', webview: '110' });
    expect(parseUserAgent('')).toEqual({});
  });
  it('baseName keeps the file only', () => {
    expect(baseName('http://10.0.0.1:8090/assets/index-ab12.js?x=1')).toBe('index-ab12.js');
    expect(baseName('')).toBe('');
  });
  it('error hooks log message and file name, once', () => {
    installErrorHooks();
    installErrorHooks();
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom', filename: 'http://10.0.0.1/a/b/main.js?q=1' }));
    const p = new Event('unhandledrejection') as Event & { reason?: unknown };
    p.reason = new Error('отклонено http://10.0.0.1/x?y=1');
    window.dispatchEvent(p);
    expect(logEntries().map((e) => e.x)).toEqual(['Ошибка: boom (main.js)', 'Необработанная ошибка: отклонено http://сервер']);
    expect(logEntries()[0].l).toBe('error');
  });
  it('error hooks survive odd reasons', () => {
    installErrorHooks();
    const p = new Event('unhandledrejection') as Event & { reason?: unknown };
    p.reason = undefined;
    expect(() => window.dispatchEvent(p)).not.toThrow();
    expect(logEntries().length).toBe(1);
  });
  it('a refused write is warned about once, and the log itself keeps working', () => {
    installErrorHooks();
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === 'tsp.big') throw new Error('quota exceeded');
      return real.call(this, k, v);
    };
    try {
      expect(saveJson('tsp.big', { a: 1 })).toBe(false);
      expect(saveJson('tsp.big', { a: 2 })).toBe(false);
    } finally {
      Storage.prototype.setItem = real;
    }
    const warned = logEntries().filter((e) => e.x.indexOf('Память приложения не приняла запись') === 0);
    expect(warned.length).toBe(1);
    expect(warned[0].l).toBe('warn');
    expect(warned[0].x).toContain('tsp.big');
    // the ring still persists afterwards: reporting a failure must not eat the log
    flushLog();
    expect(localStorage.getItem(LOG_KEY)).toContain('tsp.big');
  });
});
