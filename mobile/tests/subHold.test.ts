import { beforeEach, describe, expect, it } from 'vitest';
import { checkCount, CHECK_STATE_MS, isSubHeld, lastCheck, rememberCheck, setLastCheck, setSubHeld, withoutHeld } from '../src/monitor/subHold';

beforeEach(() => localStorage.clear());

describe('manual subscription pause and check count', () => {
  it('drops a held subscription from a check list', () => {
    setSubHeld('a', true);
    expect(isSubHeld('a')).toBe(true);
    expect(withoutHeld([{ id: 'a' }, { id: 'b' }]).map((s) => s.id)).toEqual(['b']);
    setSubHeld('a', false);
    expect(withoutHeld([{ id: 'a' }])).toHaveLength(1);
  });

  it('keeps counting after the stored timestamps are capped', () => {
    for (let i = 0; i < 9; i++) rememberCheck('s', i);
    expect(checkCount('s')).toBe(9);
  });

  it('remembers the outcome of the last check and forgets it after a day', () => {
    expect(lastCheck('s')).toBeNull();
    setLastCheck('s', 'found', 1000, 3, 'q1');
    expect(lastCheck('s', 1000)).toEqual({ at: 1000, kind: 'found', n: 3, search: 'q1' });
    expect(lastCheck('s', 1000 + CHECK_STATE_MS)).not.toBeNull();
    expect(lastCheck('s', 1000 + CHECK_STATE_MS + 1)).toBeNull();
    // the newest run wins
    setLastCheck('s', 'error', 2000, 0, 'q1');
    expect(lastCheck('s', 2000)).toEqual({ at: 2000, kind: 'error', n: 0, search: 'q1' });
  });

  it('hides an outcome that belongs to another search of the same subscription', () => {
    setLastCheck('s', 'none', 1000, 0, 'query Dune, 1080');
    expect(lastCheck('s', 1000, 'query Dune, 1080')).not.toBeNull();
    // the person changed the filter: the old outcome says nothing about the new search
    expect(lastCheck('s', 1000, 'query Dune, 2160')).toBeNull();
  });

  it('drops entries nobody will read again when a check is stored', () => {
    const now = 1_700_000_000_000;
    setLastCheck('old', 'none', now - CHECK_STATE_MS - 1, 0, 'q', now);
    setLastCheck('fresh', 'found', now - 60000, 2, 'q', now);
    setLastCheck('new', 'none', now, 0, 'q', now);
    const kept = JSON.parse(localStorage.getItem('tsp.subLastCheck') || '{}');
    expect(Object.keys(kept).sort()).toEqual(['fresh', 'new']);
    expect(kept.old).toBeUndefined();
  });

  it('ignores junk in the store instead of showing a state', () => {
    localStorage.setItem('tsp.subLastCheck', JSON.stringify({ a: null, b: { at: 0, kind: 'found', n: 1 }, c: { at: 5, kind: 'nope', n: 1 }, d: { at: 5, kind: 'none' } }));
    expect(lastCheck('a')).toBeNull();
    expect(lastCheck('b')).toBeNull();
    expect(lastCheck('c')).toBeNull();
    expect(lastCheck('d', 5)).toEqual({ at: 5, kind: 'none', n: 0, search: '' });
  });
});
