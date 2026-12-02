import { describe, it, expect } from 'vitest';
import { mergeSeasonEpisodes } from '../../src/lib/useTmdbEpisodes';

const ep = (n: number, title: string, airDate = '2026-10-01') => ({ n, title, airDate, runtime: 40, overview: '' });
const saved = { 1: ep(1, 'Пилот', ''), 2: ep(2, 'Вторая', '') };

describe('mergeSeasonEpisodes', () => {
  it('keeps the saved names when the season failed to load', () => {
    const m = mergeSeasonEpisodes(saved, {});
    expect(Object.keys(m).length).toBe(2);
    expect(m[1].title).toBe('Пилот');
    expect(m[2].title).toBe('Вторая');
  });
  it('lets a real fresh title win and takes the fresh dates', () => {
    const m = mergeSeasonEpisodes(saved, { 1: ep(1, 'Пилот снова', '2026-01-01') });
    expect(m[1].title).toBe('Пилот снова');
    expect(m[1].airDate).toBe('2026-01-01');
    expect(m[1].runtime).toBe(40);
    expect(m[2].title).toBe('Вторая');
  });
  it('rescues a saved title where TMDB sends only a placeholder', () => {
    const m = mergeSeasonEpisodes(saved, { 1: ep(1, 'Episode 1', '2026-01-01') });
    expect(m[1].title).toBe('Пилот');
    expect(m[1].airDate).toBe('2026-01-01');
  });
  it('adds episodes the storage does not know', () => {
    const m = mergeSeasonEpisodes(saved, { 3: ep(3, 'Третья') });
    expect(m[3].title).toBe('Третья');
    expect(Object.keys(m).length).toBe(3);
  });
});
