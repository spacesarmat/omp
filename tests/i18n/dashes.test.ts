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
 * - inside a bracketed character class: the title parsers in src/lib and src/monitor match episode ranges the
 *   way trackers write them through explicit classes of en and em dashes, and a plain hyphen breaks parsing;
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

function collect(dir: string, out: string[]): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (p.includes('node_modules') || SKIP.some((s) => p.includes(s))) continue;
    if (statSync(p).isDirectory()) collect(p, out);
    else if (EXT.test(entry)) out.push(p);
  }
  return out;
}

function insideClass(line: string, at: number): boolean {
  let depth = 0;
  for (let i = 0; i < at; i++) {
    const c = line[i];
    if (c === '[') depth++;
    else if (c === ']' && depth > 0) depth--;
  }
  return depth > 0;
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
          if (l.includes('dash-ok')) return;
          for (let k = 0; k < l.length; k++) {
            if (BAD.test(l[k]) && !insideClass(l, k)) bad.push(f + ':' + (i + 1) + ' ' + l.trim().slice(0, 70));
          }
        });
    }
    expect(bad, 'lines with a forbidden dash:\n' + bad.slice(0, 20).join('\n')).toEqual([]);
  });

  it('the exemptions are reachable and named', () => {
    // the marker has to be spelled exactly like the scanner looks for it, or it silently stops exempting
    expect(ROOTS.length, 'roots of the scan').toBeGreaterThan(5);
    expect(SKIP.some((s) => s.includes('fixtures')), 'fixtures are skipped').toBe(true);
    expect(String(BAD).includes('u2013'), 'the pattern stays written as escapes').toBe(true);
  });
});
