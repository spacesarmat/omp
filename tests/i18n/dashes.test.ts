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
 *   trackers write them, through explicit classes of en and em dashes, and a plain hyphen breaks the parsing;
 *   a bracket only counts as a class when its content looks like one (see classSpans), so display text in an
 *   array literal or in Markdown brackets is still caught;
 * - a line marked dash-ok: a test that pushes a real tracker title or a cp1251 byte through the code needs that
 *   exact character, and replacing it makes the test assert something else;
 * - a fixtures directory: pages captured from real trackers must stay byte for byte what the site served.
 *
 * android/ and the compose files of ops/vps are deliberately not in the roots: the first compares warning texts
 * of the pinned player core character by character, the second would make the server recreate containers.
 */
// Written as escapes on purpose: a literal in this file would make the test flag its own source.
const BAD = /[\u2013\u2014]/;
const ROOTS = ['src', join('mobile', 'src'), join('mobile', 'tests'), 'tests', 'scripts', 'docs', '.github', join('ops', 'vps', 'site'), join('ops', 'billing', 'src')];
const EXT = /\.(ts|tsx|mjs|js|json|md|html|css|yml|yaml)$/;
const SKIP = [join('docs', 'superpowers'), 'fixtures' + sep, join('android', 'vendor')];

/**
 * Spans of bracketed groups that read as a regex character class: no quotes and no spaces inside, and short.
 * A class body is a set of single characters and escapes (`\s`, `\-`), so anything holding a string literal or
 * a word with a space is an array, an index or Markdown link text, and its dashes stay forbidden.
 */
function classSpans(line: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++;
      continue;
    }
    if (line[i] !== '[') continue;
    let j = i + 1;
    let body = '';
    let closed = -1;
    for (; j < line.length; j++) {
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
    if (body.length && body.length <= 40 && !/['"`\s]/.test(body)) spans.push([i, closed]);
    i = closed;
  }
  return spans;
}

/** Positions of forbidden dashes in one line. */
function badPositions(line: string): number[] {
  if (line.includes('dash-ok')) return [];
  const spans = classSpans(line);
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
      readFileSync(f, 'utf8')
        .split(/\r?\n/)
        .forEach((l, i) => {
          if (badPositions(l).length) bad.push(f + ':' + (i + 1) + ' ' + l.trim().slice(0, 70));
        });
    }
    expect(bad, 'lines with a forbidden dash:\n' + bad.slice(0, 20).join('\n')).toEqual([]);
  });

  it('a regex character class keeps its dashes', () => {
    expect(badPositions("const D = '[-\u2013\u2014]';")).toEqual([]);
    expect(badPositions('const cut = first.slice(0, end).replace(/[\\s\\-\u2013:,]+$/, \'\').trim();')).toEqual([]);
    expect(badPositions('const h = /^##\\s+v?(?:-beta\\.\\d+)?)(?:\\s*[(\\[\u2014\u2013-].*)?$/.exec(line);')).toEqual([]);
    expect(badPositions("const ONE = new RegExp('(?:^|[^0-9\\\\-]', 'i');")).toEqual([]);
  });

  it('bracketed display text is not a character class', () => {
    // an array of labels, an index and a Markdown link all sit in brackets and all must still fail
    expect(badPositions("const labels = ['Save \u2014 continue'];").length).toBe(1);
    expect(badPositions('see [the guide \u2013 section 2] for details').length).toBe(1);
    expect(badPositions('rows.push([title, \'\u2013\']);').length).toBeGreaterThan(0);
    expect(badPositions("const list = ['\u2013'];").length).toBeGreaterThan(0);
  });

  it('the dash-ok marker exempts a line and nothing else', () => {
    expect(badPositions("expect(encodeWin1251('a\u2014b')).toBe('%97'); // dash-ok: the byte under test")).toEqual([]);
    expect(badPositions("expect(encodeWin1251('a\u2014b')).toBe('%97');").length).toBe(1);
  });

  it('the exemptions are reachable and named', () => {
    // the marker has to be spelled exactly like the scanner looks for it, or it silently stops exempting
    expect(ROOTS.length, 'roots of the scan').toBeGreaterThan(5);
    expect(SKIP.some((s) => s.includes('fixtures')), 'fixtures are skipped').toBe(true);
    expect(String(BAD).includes('u2013'), 'the pattern stays written as escapes').toBe(true);
  });
});
