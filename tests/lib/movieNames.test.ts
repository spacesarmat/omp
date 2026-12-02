import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { movieName, movieNameFor, movieId, movieMatchStamp, rememberMovie, resetMovieNames, MOVIE_MAX } from '../../src/lib/movieNames';
import { lang } from '../../src/i18n';

const KEY = 'tsp.movieTmdb';

beforeEach(() => {
  localStorage.removeItem(KEY);
  resetMovieNames();
  lang.value = 'ru';
});
afterEach(() => {
  localStorage.removeItem(KEY);
  resetMovieNames();
  lang.value = 'ru';
});

describe('movieNames: the saved TMDB title of a film', () => {
  it('remembers a matched film and reads it back in a new session', () => {
    rememberMovie('C1', { id: 11, title: 'Сигнал', year: 2026 }, 1000);
    expect(movieName('c1')).toBe('Сигнал');
    expect(movieId('C1')).toBe(11);
    resetMovieNames();
    expect(movieName('c1')).toBe('Сигнал');
  });
  it('is silent for an unknown film and for junk input', () => {
    expect(movieName('')).toBe('');
    expect(movieId('')).toBe(0);
    expect(movieName('nope')).toBe('');
    rememberMovie('', { id: 1, title: 'X', year: 2000 });
    rememberMovie('a1', { id: 0, title: 'X', year: 2000 });
    rememberMovie('a1', { id: 1, title: '', year: 2000 });
    expect(movieName('a1')).toBe('');
  });
  it('names a film from any release of it', () => {
    rememberMovie('a1', { id: 5, title: 'Сигнал', year: 2026 }, 1000);
    expect(movieNameFor(['zz', 'b1', 'a1'])).toBe('Сигнал');
    expect(movieNameFor(['zz', 'b1'])).toBe('');
    expect(movieNameFor([])).toBe('');
  });
  it('marks a new match so the film groups are rebuilt', () => {
    const before = movieMatchStamp();
    rememberMovie('a1', { id: 5, title: 'Сигнал', year: 2026 }, 1000);
    expect(movieMatchStamp()).toBeGreaterThan(before);
  });
  it('does not lend another language title to this one', () => {
    rememberMovie('a1', { id: 5, title: 'Сигнал', year: 2026 }, 1000);
    lang.value = 'en';
    resetMovieNames();
    expect(movieName('a1')).toBe('');
    lang.value = 'ru';
    resetMovieNames();
    expect(movieName('a1')).toBe('Сигнал');
  });
  it('retains both translations after saving the same release in two languages', () => {
    rememberMovie('A1', { id: 11, title: 'Сигнал', year: 2026 }, 1000);
    lang.value = 'en';
    expect(movieId('a1')).toBe(11);
    expect(movieName('a1')).toBe('');
    rememberMovie('a1', { id: 11, title: 'Signal', year: 2026 }, 1001);
    resetMovieNames();
    expect(movieName('A1')).toBe('Signal');
    lang.value = 'ru';
    expect(movieName('a1')).toBe('Сигнал');
  });

  it('keeps the most recent MOVIE_MAX films', () => {
    for (let i = 0; i < MOVIE_MAX + 10; i++) rememberMovie('h' + i, { id: i + 1, title: 'Фильм ' + i, year: 2000 }, 1000 + i);
    expect(movieName('h0')).toBe('');
    expect(movieName('h9')).toBe('');
    expect(movieName('h10')).toBe('Фильм 10');
    expect(movieName('h' + (MOVIE_MAX + 9))).toBe('Фильм ' + (MOVIE_MAX + 9));
  });
  it('ignores a broken stored row', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        a1: { id: 3, t: { ru: '' } },
        b1: { id: 0, t: { ru: 'x' } },
        c1: 'no',
        d1: { id: 4, t: { ru: 'Д' } },
        e1: { id: 5, t: { en: 'Е' } },
        f1: { id: 6, t: 'no' },
      }),
    );
    resetMovieNames();
    expect(movieName('a1')).toBe('');
    expect(movieName('b1')).toBe('');
    expect(movieName('c1')).toBe('');
    expect(movieName('d1')).toBe('Д');
    expect(movieName('e1')).toBe('');
  });
});
