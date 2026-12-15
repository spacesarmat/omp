import { describe, it, expect, beforeEach } from 'vitest';
import {
  reloadProgress, saveProgress, getLocalProgress, isWatched, resumePosition, progressRatio,
  markWatched, clearProgress, serverViewed, continueWatching, refreshViewed, resetViewed, carryProgress,
} from '../../src/store/progress';
import type { Torrent } from '../../src/api/types';
import { deviceRecords, resetDeviceDb } from '../../src/store/deviceDb';

const H = 'a'.repeat(40);
const H2 = 'b'.repeat(40);

beforeEach(() => {
  localStorage.clear();
  resetDeviceDb();
  reloadProgress();
  serverViewed.value = [];
});

describe('progress store', () => {
  it('saves and resumes', () => {
    saveProgress(H, 1, 120, 1000);
    expect(getLocalProgress(H, 1)!.time).toBe(120);
    expect(resumePosition(H, 1)).toBe(120);
    expect(isWatched(H, 1)).toBe(false);
    expect(progressRatio(H, 1)).toBeCloseTo(0.12);
    reloadProgress();
    expect(resumePosition(H, 1)).toBe(120);
  });
  it('does not resume tiny or finished positions', () => {
    saveProgress(H, 1, 5, 1000);
    expect(resumePosition(H, 1)).toBe(0);
    saveProgress(H, 1, 950, 1000);
    expect(resumePosition(H, 1)).toBe(0);
    expect(isWatched(H, 1)).toBe(true);
  });
  it('uses server viewed when no local data', () => {
    serverViewed.value = [{ hash: H, file_index: 2, timecode: 0 }, { hash: H, file_index: 3, timecode: 300 }, { hash: H, file_index: 4, timecode: 1 }];
    expect(isWatched(H, 2)).toBe(false);
    expect(isWatched(H, 3)).toBe(false);
    expect(resumePosition(H, 3)).toBe(300);
    expect(isWatched(H, 4)).toBe(true);
    expect(resumePosition(H, 4)).toBe(0);
    expect(isWatched(H, 5)).toBe(false);
  });
  it('marks and clears', () => {
    markWatched(H, 1);
    expect(isWatched(H, 1)).toBe(true);
    saveProgress(H, 2, 100, 1000);
    clearProgress(H);
    expect(getLocalProgress(H, 1)).toBeNull();
    expect(getLocalProgress(H, 2)).toBeNull();
    const gone = deviceRecords().filter((r) => r.kind === 'progress' && r.deleted);
    expect(gone.length).toBeGreaterThan(0);
  });
  it('builds continue watching list', () => {
    const list = [{ hash: H, title: 'A', stat: 5 }, { hash: H2, title: 'B', stat: 5 }] as Torrent[];
    saveProgress(H, 1, 100, 1000);
    saveProgress(H, 2, 200, 1000);
    saveProgress(H2, 1, 960, 1000);
    saveProgress('c'.repeat(40), 1, 100, 1000);
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].torrent.hash).toBe(H);
    expect(r[0].fileIndex).toBe(2);
    saveProgress(H2, 1, 960, 1000, true);
    const again = continueWatching(list);
    expect(again.some((e) => e.torrent.hash === H2 && e.fileIndex === 1)).toBe(true);
  });
  it('copies an unfinished near-end position with its open flag', () => {
    saveProgress(H, 1, 950, 1000, true);
    expect(carryProgress(H, H2, { 1: 4 })).toBe(1);
    const copied = getLocalProgress(H2, 4);
    expect(copied && copied.open).toBe(true);
    expect(isWatched(H2, 4)).toBe(false);
    expect(resumePosition(H2, 4)).toBe(950);
  });
  it('refreshViewed loads from client and ignores errors', async () => {
    await refreshViewed({ viewedList: () => Promise.resolve([{ hash: H, file_index: 1 }]) } as any);
    expect(serverViewed.value).toHaveLength(1);
    await refreshViewed({ viewedList: () => Promise.reject(new Error('x')) } as any);
    expect(serverViewed.value).toHaveLength(1);
  });
  it('ignores a stale viewedList after resetViewed', async () => {
    let resolve!: (v: any) => void;
    const p = refreshViewed({ viewedList: () => new Promise<any>((r) => { resolve = r; }) } as any);
    resetViewed();
    resolve([{ hash: H, file_index: 1 }]);
    await p;
    expect(serverViewed.value).toEqual([]);
  });
  it('adds server timecodes after local entries', () => {
    const list = [{ hash: H, title: 'A', stat: 5 }, { hash: H2, title: 'B', stat: 5 }, { hash: 'd'.repeat(40), title: 'D', stat: 5 }] as Torrent[];
    saveProgress(H, 1, 100, 1000);
    serverViewed.value = [
      { hash: H, file_index: 1, timecode: 500 },
      { hash: H2, file_index: 3, timecode: 300 },
      { hash: 'd'.repeat(40), file_index: 1, timecode: 5 },
      { hash: 'e'.repeat(40), file_index: 1, timecode: 400 },
    ];
    const r = continueWatching(list);
    expect(r.map((e) => [e.torrent.hash, e.fileIndex, e.progress.time, e.progress.duration])).toEqual([
      [H, 1, 100, 1000],
      [H2, 3, 300, 0],
    ]);
  });
  it('offers the further file when the server knows more than this device', () => {
    // TorrServer marks carry no timestamp, so progression is the only comparison: the TV watched episode 5,
    // the phone still has its own stale episode 1 - continuing must mean episode 5
    const list = [{ hash: H, title: 'A', stat: 5 }] as Torrent[];
    saveProgress(H, 1, 100, 1000);
    serverViewed.value = [{ hash: H, file_index: 5, timecode: 300 }];
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].fileIndex).toBe(5);
    expect(r[0].progress.time).toBe(300);
  });
  it('keeps the local file when this device is already further', () => {
    const list = [{ hash: H, title: 'A', stat: 5 }] as Torrent[];
    saveProgress(H, 5, 300, 1000);
    serverViewed.value = [{ hash: H, file_index: 2, timecode: 400 }];
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].fileIndex).toBe(5);
    expect(r[0].progress.time).toBe(300);
  });
  it('does not let the random order of the server list change the result', () => {
    // ListViewed walks a Go map, so the same server can return these marks in any order
    const list = [{ hash: H, title: 'A', stat: 5 }] as Torrent[];
    saveProgress(H, 1, 100, 1000);
    serverViewed.value = [
      { hash: H, file_index: 3, timecode: 200 },
      { hash: H, file_index: 7, timecode: 400 },
      { hash: H, file_index: 5, timecode: 300 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(7);
    serverViewed.value = [
      { hash: H, file_index: 5, timecode: 300 },
      { hash: H, file_index: 7, timecode: 400 },
      { hash: H, file_index: 3, timecode: 200 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(7);
  });
});
