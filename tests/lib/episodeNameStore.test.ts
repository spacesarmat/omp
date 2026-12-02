import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { applyLanguageSetting } from '../../src/i18n';
import { cachedEpisodeName, forgetEpisodeNames, rememberEpisodeName, rememberSeasonNames, resetEpisodeNames, savedSeasonNames, EP_MAX } from '../../src/lib/episodeNames';

const KEY = 'tsp.epNames';

beforeEach(() => {
  localStorage.removeItem(KEY);
  resetEpisodeNames();
  applyLanguageSetting('ru');
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.removeItem(KEY);
  resetEpisodeNames();
  applyLanguageSetting('ru');
});

describe('saved episode names', () => {
  it('restores a title in a new session instead of showing the code', () => {
    rememberEpisodeName('h', 4, 1, 'Что тебя не убивает');
    vi.advanceTimersByTime(1100);
    resetEpisodeNames();
    expect(cachedEpisodeName('h', 4, 1)).toBe('Что тебя не убивает');
  });
  it('seeds only the requested release and season without inventing episode metadata', () => {
    rememberEpisodeName('H', 1, 2, 'Переправа');
    rememberEpisodeName('h', 2, 2, 'Другой сезон');
    rememberEpisodeName('other', 1, 3, 'Другой сериал');
    vi.advanceTimersByTime(1100);
    resetEpisodeNames();

    expect(savedSeasonNames('H', 1)).toEqual({
      2: { n: 2, title: 'Переправа', airDate: '', runtime: 0, overview: '' },
    });
    expect(savedSeasonNames('h', 3)).toEqual({});
    applyLanguageSetting('en');
    expect(savedSeasonNames('h', 1)).toEqual({});
  });
  it('waits for the burst of a season screen and writes once', () => {
    for (let i = 1; i <= 8; i++) rememberEpisodeName('h', 4, i, 'Серия названа ' + i);
    expect(localStorage.getItem(KEY)).toBeNull();
    vi.advanceTimersByTime(1100);
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(Object.keys(raw)).toEqual(['ru']);
    expect(Object.keys(raw.ru).length).toBe(8);
  });
  it('keeps names of the language they came from', () => {
    rememberEpisodeName('h', 4, 1, 'Что тебя не убивает');
    vi.advanceTimersByTime(1100);
    applyLanguageSetting('en');
    expect(cachedEpisodeName('h', 4, 1)).toBe('');
    applyLanguageSetting('ru');
    expect(cachedEpisodeName('h', 4, 1)).toBe('Что тебя не убивает');
  });
  it('drops a corrected show from the storage too', () => {
    rememberEpisodeName('h', 4, 1, 'Что тебя не убивает');
    rememberEpisodeName('other', 1, 1, 'Другое');
    vi.advanceTimersByTime(1100);
    forgetEpisodeNames(['h']);
    vi.advanceTimersByTime(1100);
    resetEpisodeNames();
    expect(cachedEpisodeName('h', 4, 1)).toBe('');
    expect(cachedEpisodeName('other', 1, 1)).toBe('Другое');
  });
  it('caps the stored titles at EP_MAX, oldest first', () => {
    // «Эпизод 7» is TMDB's own stand-in and is never kept: real names only
    for (let i = 0; i < EP_MAX + 20; i++) rememberEpisodeName('h' + i, 1, i + 1, 'Название ' + i);
    vi.advanceTimersByTime(1100);
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(Object.keys(raw.ru).length).toBe(EP_MAX);
    expect(cachedEpisodeName('h0', 1, 1)).toBe('');
    expect(cachedEpisodeName('h20', 1, 21)).toBe('Название 20');
  });
  it('keeps the languages apart in storage', () => {
    rememberEpisodeName('h', 4, 1, 'Что тебя не убивает');
    vi.advanceTimersByTime(1100);
    applyLanguageSetting('en');
    rememberEpisodeName('h', 4, 1, 'What Does Not Kill You');
    vi.advanceTimersByTime(1100);
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(raw.ru['h:4:1']).toBe('Что тебя не убивает');
    expect(raw.en['h:4:1']).toBe('What Does Not Kill You');
    expect(cachedEpisodeName('h', 4, 1)).toBe('What Does Not Kill You');
    applyLanguageSetting('ru');
    expect(cachedEpisodeName('h', 4, 1)).toBe('Что тебя не убивает');
  });
  it('forgets a corrected show in every language', () => {
    rememberEpisodeName('h', 4, 1, 'Что тебя не убивает');
    vi.advanceTimersByTime(1100);
    applyLanguageSetting('en');
    rememberEpisodeName('h', 4, 1, 'What Does Not Kill You');
    applyLanguageSetting('ru');
    forgetEpisodeNames(['h']);
    vi.advanceTimersByTime(1100);
    applyLanguageSetting('en');
    expect(cachedEpisodeName('h', 4, 1)).toBe('');
    applyLanguageSetting('ru');
    expect(cachedEpisodeName('h', 4, 1)).toBe('');
  });
  it('files a late answer under the language it was asked in', () => {
    rememberEpisodeName('h', 4, 1, 'Что тебя не убивает', 'ru');
    applyLanguageSetting('en');
    expect(cachedEpisodeName('h', 4, 1)).toBe('');
    vi.advanceTimersByTime(1100);
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(raw.ru['h:4:1']).toBe('Что тебя не убивает');
    expect(raw.en === undefined || raw.en['h:4:1'] === undefined).toBe(true);
  });
  it('does not erase the season when one episode has no name', () => {
    rememberEpisodeName('h', 4, 1, 'Пилот');
    rememberEpisodeName('h', 4, 2, 'Episode 2');
    vi.advanceTimersByTime(1100);
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(raw.ru['h:4:1']).toBe('Пилот');
    expect(raw.ru['h:4:2'] === undefined).toBe(true);
    resetEpisodeNames();
    expect(cachedEpisodeName('h', 4, 1)).toBe('Пилот');
  });
  it('keeps both languages asked inside one save window', () => {
    rememberEpisodeName('h', 4, 1, 'Что тебя не убивает', 'ru');
    rememberEpisodeName('h', 4, 1, 'What Does Not Kill You', 'en');
    vi.advanceTimersByTime(1100);
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(raw.ru['h:4:1']).toBe('Что тебя не убивает');
    expect(raw.en['h:4:1']).toBe('What Does Not Kill You');
  });
  it('cancels a queued write of a corrected show', () => {
    rememberEpisodeName('h', 4, 1, 'Старое имя');
    applyLanguageSetting('en');
    forgetEpisodeNames(['h']);
    vi.advanceTimersByTime(1100);
    applyLanguageSetting('ru');
    expect(cachedEpisodeName('h', 4, 1)).toBe('');
  });
  it('shows a queued name when the language reloads before the write', () => {
    rememberEpisodeName('h', 4, 1, 'Что тебя не убивает');
    applyLanguageSetting('en');
    expect(cachedEpisodeName('h', 4, 1)).toBe('');
    applyLanguageSetting('ru');
    expect(cachedEpisodeName('h', 4, 1)).toBe('Что тебя не убивает');
  });
  it('does not let a placeholder delete a saved name', () => {
    rememberEpisodeName('h', 4, 1, 'Пилот');
    vi.advanceTimersByTime(1100);
    rememberSeasonNames('h', 4, { 1: { n: 1, title: 'Episode 1', airDate: '', runtime: 0, overview: '' }, 2: { n: 2, title: 'Вторая', airDate: '', runtime: 0, overview: '' } });
    vi.advanceTimersByTime(1100);
    resetEpisodeNames();
    expect(cachedEpisodeName('h', 4, 1)).toBe('Пилот');
    expect(cachedEpisodeName('h', 4, 2)).toBe('Вторая');
  });
  it('writes a correction without waiting for the debounce', () => {
    rememberEpisodeName('h', 4, 1, 'Пилот');
    vi.advanceTimersByTime(1100);
    forgetEpisodeNames(['h']);
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    expect(raw.ru === undefined).toBe(true);
  });
  it('ignores a stored snapshot of another shape', () => {
    localStorage.setItem(KEY, JSON.stringify({ l: 'ru', m: 'no' }));
    resetEpisodeNames();
    expect(cachedEpisodeName('h', 1, 1)).toBe('');
    localStorage.setItem(KEY, JSON.stringify([1, 2]));
    resetEpisodeNames();
    expect(cachedEpisodeName('h', 1, 1)).toBe('');
  });
});
