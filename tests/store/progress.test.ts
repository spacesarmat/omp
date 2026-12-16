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
  it('picks the furthest server episode whatever order /viewed returned', () => {
    // ListViewed walks a Go map, so the same server answers with these marks in any order
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 2, path: 'Show/Season 01/S01E02.mkv', length: 1 },
        { id: 3, path: 'Show/Season 01/S01E03.mkv', length: 1 },
        { id: 5, path: 'Show/Season 01/S01E05.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    serverViewed.value = [
      { hash: H, file_index: 2, timecode: 200 },
      { hash: H, file_index: 5, timecode: 300 },
      { hash: H, file_index: 3, timecode: 100 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(5);
    serverViewed.value = [
      { hash: H, file_index: 3, timecode: 100 },
      { hash: H, file_index: 5, timecode: 300 },
      { hash: H, file_index: 2, timecode: 200 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(5);
  });
  it('orders server marks by the episode in the path, not by the file number', () => {
    // a multi-season pack: file 1 is S02E01, file 3 is S01E01 - the bigger number is the earlier episode
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show/S02E01.mkv', length: 1 },
        { id: 3, path: 'Show/S01E01.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    serverViewed.value = [
      { hash: H, file_index: 3, timecode: 500 },
      { hash: H, file_index: 1, timecode: 400 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(1);
    serverViewed.value = [
      { hash: H, file_index: 1, timecode: 400 },
      { hash: H, file_index: 3, timecode: 500 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(1);
  });
  it('falls back to the file number when no path names an episode', () => {
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'movie part 1.mkv', length: 1 },
        { id: 4, path: 'movie part 4.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    serverViewed.value = [
      { hash: H, file_index: 1, timecode: 100 },
      { hash: H, file_index: 4, timecode: 200 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(4);
  });
  it('ranks by the episode when the row carries no file_stats', () => {
    // a library row often arrives with the names only inside `data` (src/store/library.ts)
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      data: JSON.stringify({ TorrServer: { Files: [
        { id: 1, path: 'Show/S02E01.mkv', length: 1 },
        { id: 3, path: 'Show/S01E01.mkv', length: 1 },
      ] } }),
    }] as unknown as Torrent[];
    serverViewed.value = [
      { hash: H, file_index: 3, timecode: 500 },
      { hash: H, file_index: 1, timecode: 400 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(1);
  });
  it('reads a bare episode number in a season folder', () => {
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Season 1/Show - 01.mkv', length: 1 },
        { id: 2, path: 'Season 1/Show - 05.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    serverViewed.value = [
      { hash: H, file_index: 1, timecode: 400 },
      { hash: H, file_index: 2, timecode: 300 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(2);
    serverViewed.value = [
      { hash: H, file_index: 2, timecode: 300 },
      { hash: H, file_index: 1, timecode: 400 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(2);
  });
  it('keeps the larger file number when no name carries an episode', () => {
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show/Season 01/part one.mkv', length: 1 },
        { id: 4, path: 'Show/Season 01/part four.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    serverViewed.value = [
      { hash: H, file_index: 1, timecode: 400 },
      { hash: H, file_index: 4, timecode: 300 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(4);
    serverViewed.value = [
      { hash: H, file_index: 4, timecode: 300 },
      { hash: H, file_index: 1, timecode: 400 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(4);
  });
  it('keeps the folder season when the name gives only an episode', () => {
    // fileEpisodes reads «- 05» as an episode but no season; the season lives in the folder name, and without it
    // S01E05 would outrank S02E01
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Season 1/Show - 05.mkv', length: 1 },
        { id: 2, path: 'Season 2/Show - 01.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    serverViewed.value = [
      { hash: H, file_index: 1, timecode: 400 },
      { hash: H, file_index: 2, timecode: 300 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(2);
    serverViewed.value = [
      { hash: H, file_index: 2, timecode: 300 },
      { hash: H, file_index: 1, timecode: 400 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(2);
  });
  it('keeps a local row ahead of a server mark of the same show', () => {
    // a server mark has no time and no duration, and continueCards drops such a row: overriding a local row
    // with it would remove the card instead of moving it forward
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show/S01E01.mkv', length: 1 },
        { id: 5, path: 'Show/S01E05.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    saveProgress(H, 1, 100, 1000);
    serverViewed.value = [{ hash: H, file_index: 5, timecode: 300 }];
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].fileIndex).toBe(1);
    expect(r[0].progress.updated).toBeGreaterThan(0);
  });
  it('keeps the newest local file when this device went back', () => {
    // rewinding to an earlier episode must win over the older mark of a later one
    const list = [{ hash: H, title: 'A', stat: 5 }] as Torrent[];
    saveProgress(H, 5, 300, 1000);
    saveProgress(H, 2, 100, 1000);
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].fileIndex).toBe(2);
  });
  it('does not step back to an older mark once the newer episode is finished', () => {
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show/S01E03.mkv', length: 1 },
        { id: 2, path: 'Show/S01E04.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    serverViewed.value = [
      { hash: H, file_index: 1, timecode: 400 },
      { hash: H, file_index: 2, timecode: 300 },
    ];
    expect(continueWatching(list)[0].fileIndex).toBe(2);
    markWatched(H, 2);
    expect(continueWatching(list).some((e) => e.torrent.hash === H)).toBe(false);
  });
  it('still takes a mark of an episode after the finished one', () => {
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show/S01E03.mkv', length: 1 },
        { id: 2, path: 'Show/S01E04.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    markWatched(H, 1);
    serverViewed.value = [
      { hash: H, file_index: 1, timecode: 400 },
      { hash: H, file_index: 2, timecode: 300 },
    ];
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].fileIndex).toBe(2);
  });
  it('keeps a mark of a later file when no name carries an episode number', () => {
    // both files rank -1, so only the file order tells them apart: finishing file 1 must not hide file 4
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show/Season 01/part one.mkv', length: 1 },
        { id: 4, path: 'Show/Season 01/part four.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    markWatched(H, 1);
    serverViewed.value = [{ hash: H, file_index: 4, timecode: 300 }];
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].fileIndex).toBe(4);
  });
  it('does not offer a second copy of an episode that is already finished', () => {
    // file 9 names the same episode as the finished file 1: a larger file number is not a later episode
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show.S01E01.mkv', length: 1 },
        { id: 9, path: 'Show.S01E01.Director.mkv', length: 1 },
        { id: 10, path: 'Show.S01E02.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    markWatched(H, 1);
    serverViewed.value = [{ hash: H, file_index: 9, timecode: 300 }];
    expect(continueWatching(list).some((e) => e.torrent.hash === H)).toBe(false);
    serverViewed.value = [{ hash: H, file_index: 10, timecode: 300 }];
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].fileIndex).toBe(10);
  });
  it('keeps a combined file that holds an unfinished episode', () => {
    // rankOf orders by the first episode, so E01-E02 would look finished after E01: its last episode is not
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show.S01E01.mkv', length: 1 },
        { id: 9, path: 'Show.S01E01-E02.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    markWatched(H, 1);
    serverViewed.value = [{ hash: H, file_index: 9, timecode: 300 }];
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].fileIndex).toBe(9);
  });
  it('takes the highest episode of a combined name, not the last written one', () => {
    // «S01E02E01» holds E02 and E01 in the order the tracker wrote them: finishing it must not reopen E02
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show.S01E02E01.mkv', length: 1 },
        { id: 9, path: 'Show.S01E02.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    markWatched(H, 1);
    serverViewed.value = [{ hash: H, file_index: 9, timecode: 300 }];
    expect(continueWatching(list).some((e) => e.torrent.hash === H)).toBe(false);
  });
  it('keeps both kinds of finished file in mind at once', () => {
    // a named E09 must not forget that the unnamed part four was also finished: part one stays suppressed,
    // and a later unnamed part would still get its card
    const list = [{
      hash: H,
      title: 'A',
      stat: 5,
      file_stats: [
        { id: 1, path: 'Show/Season 01/part one.mkv', length: 1 },
        { id: 4, path: 'Show/Season 01/part four.mkv', length: 1 },
        { id: 9, path: 'Show.S01E09.mkv', length: 1 },
      ],
    }] as unknown as Torrent[];
    markWatched(H, 4);
    markWatched(H, 9);
    serverViewed.value = [{ hash: H, file_index: 1, timecode: 300 }];
    expect(continueWatching(list).some((e) => e.torrent.hash === H)).toBe(false);
    serverViewed.value = [{ hash: H, file_index: 7, timecode: 300 }];
    const r = continueWatching(list);
    expect(r).toHaveLength(1);
    expect(r[0].fileIndex).toBe(7);
  });
});
