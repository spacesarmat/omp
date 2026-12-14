import { describe, it, expect, beforeEach } from 'vitest';
import { loadJson, onStorageFailure, saveJson, storageFailures, isObject } from '../../src/store/storage';

beforeEach(() => localStorage.clear());

describe('loadJson', () => {
  it('returns fallback for missing key', () => {
    expect(loadJson('tsp.x', 5)).toBe(5);
  });
  it('returns parsed value', () => {
    saveJson('tsp.x', { a: 1 });
    expect(loadJson('tsp.x', {})).toEqual({ a: 1 });
  });
  it('drops broken JSON and returns fallback', () => {
    localStorage.setItem('tsp.x', '{oops');
    expect(loadJson('tsp.x', [])).toEqual([]);
    expect(localStorage.getItem('tsp.x')).toBeNull();
  });
  it('drops values that fail validation', () => {
    localStorage.setItem('tsp.x', 'null');
    expect(loadJson('tsp.x', [], Array.isArray)).toEqual([]);
    expect(localStorage.getItem('tsp.x')).toBeNull();
  });
  it('keeps values that pass validation', () => {
    localStorage.setItem('tsp.x', '[1]');
    expect(loadJson('tsp.x', [], Array.isArray)).toEqual([1]);
  });
});

describe('isObject', () => {
  it('accepts plain objects only', () => {
    expect(isObject({})).toBe(true);
    expect(isObject([])).toBe(false);
    expect(isObject(null)).toBe(false);
    expect(isObject('x')).toBe(false);
  });
});

describe('saveJson write failures', () => {
  it('says whether the value reached storage and reports the key that refused once', () => {
    expect(saveJson('tsp.ok', { a: 1 })).toBe(true);
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.indexOf('tsp.bad') === 0) throw new Error('quota exceeded');
      return real.call(this, k, v);
    };
    const seen: string[][] = [];
    try {
      expect(saveJson('tsp.badOne', { a: 1 })).toBe(false);
      expect(saveJson('tsp.badOne', { a: 2 })).toBe(false);
      expect(saveJson('tsp.badTwo', { a: 1 })).toBe(false);
      expect(saveJson('tsp.ok', { a: 2 })).toBe(true);
      onStorageFailure((keys) => seen.push(keys)); // a late listener still learns what already failed
      expect(seen.length).toBe(1);
      expect(seen[0]).toEqual(['tsp.badOne', 'tsp.badTwo']);
      expect(storageFailures()).toEqual(['tsp.badOne', 'tsp.badTwo']);
      onStorageFailure(null);
    } finally {
      Storage.prototype.setItem = real;
    }
  });
});
