import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { movieName, movieId, rememberMovie, resetMovieNames, MOVIE_MAX } from '../../src/lib/movieNames';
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
  it('does not lend another language title to this one', () => {
    rememberMovie('a1', { id: 5, title: 'Сигнал', year: 2026 }, 1000);
    lang.value = 'en';
    resetMovieNames();
    expect(movieName('a1')).toBe('');
    lang.value = 'ru';
    resetMovieNames();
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
        a1: { id: 3, title: '', l: 'ru' },
        b1: { id: 0, title: 'x', l: 'ru' },
        c1: 'no',
        d1: { id: 4, title: 'Д', l: 'ru' },
        e1: { id: 5, title: 'Е', l: 'en' },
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
