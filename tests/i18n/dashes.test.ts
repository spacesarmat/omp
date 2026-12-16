import { describe, expect, it } from 'vitest';
// @ts-ignore node builtins
import { readdirSync, readFileSync, statSync } from 'node:fs';
// @ts-ignore node builtins
import { join, sep } from 'node:path';

/**
 * AGENTS.md allows only a hyphen: en and em dashes are banned in code, chat, site, bot and releases.
 * The machine-translated packs were full of them (2295 in src/i18n), so this test keeps them out.
 *
 * Three exemptions, each a case where a dash is data and not typography:
 * - inside a regex character class: the title parsers in src/lib and src/monitor match episode ranges the way
 *   trackers write them, through explicit classes of en and em dashes, and a plain hyphen breaks the parsing.
 *   Only a code file has one, and only where a regex actually lives (see classSpans), so a short bracket in
 *   prose, like the label of a Markdown link, is still caught;
 * - a line marked dash-ok: a test or a constant that feeds a real tracker title, a cp1251 byte or a class built
 *   from a plain string needs that exact character, and replacing it makes the code do something else;
 * - a fixtures directory: pages captured from real trackers must stay byte for byte what the site served.
 *
 * android/ and the compose files of ops/vps are deliberately not in the roots: the first compares warning texts
 * of the pinned player core character by character, the second would make the server recreate containers.
 */
// Written as escapes on purpose: a literal in this file would make the test flag its own source.
const BAD = /[\u2013\u2014]/;
const ROOTS = ['src', join('mobile', 'src'), join('mobile', 'tests'), 'tests', 'scripts', 'docs', '.github', join('ops', 'vps', 'site'), join('ops', 'billing', 'src')];
const EXT = /\.(ts|tsx|mjs|js|json|md|html|css|yml|yaml)$/;
const CODE_EXT = /\.(ts|tsx|mjs|js)$/;
const REGEX_CTX = /(RegExp\(|\.replace\(|\.replaceAll\(|\.match\(|\.matchAll\(|\.test\(|\.split\(|\/\S)/;
const SKIP = [join('docs', 'superpowers'), 'fixtures' + sep, join('android', 'vendor')];

/**
 * Spans of bracketed groups that read as a regex character class. A class body is a short set of single
 * characters and escapes (`\s`, `\-`) or a negation, and it only exists in a code file where a regex lives, so
 * an array of labels, a Markdown link with words, and a compact link label in prose all stay forbidden.
 */
function classSpans(line: string, isCode: boolean): Array<[number, number]> {
  if (!isCode) return [];
  const spans: Array<[number, number]> = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++;
      continue;
    }
    if (line[i] !== '[') continue;
    let body = '';
    let closed = -1;
    for (let j = i + 1; j < line.length; j++) {
      if (line[j] === '\\') {
        body += line[j] + (line[j + 1] ?? '');
        j++;
        continue;
      }
      if (line[j] === ']') {
        closed = j;
        break;
      }
      body += line[j];
    }
    if (closed < 0) continue;
    const shaped = body.length > 0 && body.length <= 40 && !/['"`\s]/.test(body);
    const regexHere = body.startsWith('^') || body.includes('\\') || REGEX_CTX.test(line);
    if (shaped && regexHere) spans.push([i, closed]);
    i = closed;
  }
  return spans;
}

/** Positions of forbidden dashes in one line; isCode separates a source file from Markdown, HTML and YAML. */
function badPositions(line: string, isCode = true): number[] {
  if (line.includes('dash-ok')) return [];
  const spans = classSpans(line, isCode);
  const out: number[] = [];
  for (let k = 0; k < line.length; k++) {
    if (!BAD.test(line[k])) continue;
    if (spans.some(([a, b]) => k > a && k < b)) continue;
    out.push(k);
  }
  return out;
}

function collect(dir: string, out: string[]): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (p.includes('node_modules') || SKIP.some((s) => p.includes(s))) continue;
    if (statSync(p).isDirectory()) collect(p, out);
    else if (EXT.test(entry)) out.push(p);
  }
  return out;
}

describe('no en or em dashes in source text', () => {
  it('the checked-in text uses only a hyphen', () => {
    const files: string[] = [];
    for (const r of ROOTS) {
      try {
        collect(r, files);
      } catch (e) {
        throw new Error('scan root missing: ' + r);
      }
    }
    expect(files.length, 'the scan found no files').toBeGreaterThan(100);
    const bad: string[] = [];
    for (const f of files) {
      const isCode = CODE_EXT.test(f);
      readFileSync(f, 'utf8')
        .split(/\r?\n/)
        .forEach((l, i) => {
          if (badPositions(l, isCode).length) bad.push(f + ':' + (i + 1) + ' ' + l.trim().slice(0, 70));
        });
    }
    expect(bad, 'lines with a forbidden dash:\n' + bad.slice(0, 20).join('\n')).toEqual([]);
  });

  it('a regex character class keeps its dashes', () => {
    expect(badPositions('const cut = first.slice(0, end).replace(/[\\s\\-\u2013:,]+$/, \'\').trim();')).toEqual([]);
    expect(badPositions('const h = /^##\\s+v?(?:\\s*[(\\[\u2014\u2013-].*)?$/.exec(line);')).toEqual([]);
    expect(badPositions("const ONE = new RegExp('(?:^|[^0-9\\\\-]', 'i');")).toEqual([]);
    expect(badPositions('const R = /(?:\\d{1,3}\\s*[-\u2013]\\s*\\d{1,3})/i;')).toEqual([]);
    expect(badPositions('const NEG = /[^\u2013\\s]+/;')).toEqual([]);
  });

  it('bracketed display text is not a character class', () => {
    // an array of labels, an index, a bracket in prose and a compact Markdown link label all must still fail
    expect(badPositions("const labels = ['Save \u2014 continue'];").length).toBe(1);
    expect(badPositions('see [the guide \u2013 section 2] for details').length).toBe(1);
    expect(badPositions('rows.push([title, \'\u2013\']);').length).toBeGreaterThan(0);
    expect(badPositions('compare [2160\u20134K](../tv.md) here', false).length).toBe(1);
    expect(badPositions('см. [2160\u20134K]', false).length).toBe(1);
    // a short bracket in code with no regex anywhere on the line is a range written by hand, not a class
    expect(badPositions('const note = [2160\u20134K];').length).toBe(1);
  });

  it('the dash-ok marker exempts a line and nothing else', () => {
    expect(badPositions("expect(encodeWin1251('a\u2014b')).toBe('%97'); // dash-ok: the byte under test")).toEqual([]);
    expect(badPositions("const D = '[-\u2013\u2014]'; // dash-ok: a class built from a plain string")).toEqual([]);
    expect(badPositions("expect(encodeWin1251('a\u2014b')).toBe('%97');").length).toBe(1);
  });

  it('the exemptions are reachable and named', () => {
    // the marker has to be spelled exactly like the scanner looks for it, or it silently stops exempting
    expect(ROOTS.length, 'roots of the scan').toBeGreaterThan(5);
    expect(SKIP.some((s) => s.includes('fixtures')), 'fixtures are skipped').toBe(true);
    expect(String(BAD).includes('u2013'), 'the pattern stays written as escapes').toBe(true);
    expect(CODE_EXT.test('src/monitor/episodes.ts'), 'code files are recognised').toBe(true);
    expect(CODE_EXT.test('docs/i18n-known-issues.md'), 'markdown is not a code file').toBe(false);
  });
});
