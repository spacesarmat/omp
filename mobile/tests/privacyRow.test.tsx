// RuStore п. 5.1: the privacy policy must be reachable inside the app, not only in the store card - the build
// was rejected for exactly this. The row is not gated by the settings search, and it opens the page in the
// language that page actually exists in (the site has /privacy in Russian and /privacy/en).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { Settings } from '../src/screens/Settings';
import { resetTo } from '../src/nav';
import { applyLanguageSetting } from '../../src/i18n';
import { reloadSourcePrefs } from '../../src/sources/store';
import { resetNews } from '../src/screens/News';

let el: HTMLElement;
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  });
};
const mount = () => {
  document.body.innerHTML = '<div id="app"></div>';
  el = document.getElementById('app')!;
  act(() => render(<Settings />, el));
  return el;
};
const row = () => el.querySelector('[data-row="privacy"]') as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  reloadSourcePrefs();
  resetNews();
  resetTo({ name: 'settings' });
  applyLanguageSetting('ru');
});
afterEach(() => {
  if (el) act(() => render(null, el));
  applyLanguageSetting('ru');
  vi.unstubAllGlobals();
});

describe('Settings: the privacy policy row', () => {
  it('opens the Russian page in the Russian UI', async () => {
    const opened: string[] = [];
    vi.stubGlobal('open', (url: string) => {
      opened.push(url);
      return null;
    });
    mount();
    await flush();
    expect(row().textContent).toBe('Политика конфиденциальности');
    act(() => row().click());
    expect(opened).toEqual(['https://omp-player.online/privacy']);
  });

  it('opens the English page in every other language', async () => {
    const opened: string[] = [];
    vi.stubGlobal('open', (url: string) => {
      opened.push(url);
      return null;
    });
    applyLanguageSetting('en');
    mount();
    await flush();
    expect(row().textContent).toBe('Privacy policy');
    act(() => row().click());
    expect(opened).toEqual(['https://omp-player.online/privacy/en']);
  });

  it('survives the settings search that hides the other rows', async () => {
    mount();
    await flush();
    await act(async () => {
      const input = el.querySelector('[data-settings-search]') as HTMLInputElement;
      input.value = 'абсолютно несущественный запрос';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(row()).not.toBeNull();
  });

  it('counts as a search hit instead of claiming nothing was found', async () => {
    mount();
    await flush();
    await act(async () => {
      const input = el.querySelector('[data-settings-search]') as HTMLInputElement;
      input.value = 'Политика конфиденциальности';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // the row is always rendered, so the screen must not report an empty result above it
    expect(row()).not.toBeNull();
    expect(el.querySelector('[data-settings-empty]')).toBeNull();
  });
});
