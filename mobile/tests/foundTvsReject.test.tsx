import { describe, it, expect, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const h = vi.hoisted(() => ({ handled: false, reason: '' }));

vi.mock('../src/tv/tvClient', async (orig) => ({
  ...((await orig<object>()) as object),
  connectTv: () => ({
    catch: (fn: (e: unknown) => void) => {
      h.handled = true;
      try {
        fn(new Error('Телевизор не отвечает'));
      } catch (e) {
        h.reason = 'thrower';
      }
      return undefined;
    },
  }),
}));

import { FoundTvs } from '../src/ui/FoundTvs';
import { setFoundTvDiscoverer } from '../src/tv/foundTvDiscovery';
import { forgetTv, reloadTvs, tvs } from '../src/tv/tvStore';

let el: HTMLElement;

function mount() {
  document.body.innerHTML = '<div id="app"></div>';
  el = document.getElementById('app')!;
  act(() => render(<FoundTvs />, el));
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

afterEach(() => {
  act(() => render(null, el));
  setFoundTvDiscoverer(null, null);
  for (const tv of tvs.value.slice()) forgetTv(tv.ip);
  localStorage.clear();
  reloadTvs();
  h.handled = false;
  h.reason = '';
});

describe('tap on a discovered TV', () => {
  it('handles a rejected connect instead of leaking it to the window hooks', async () => {
    setFoundTvDiscoverer(async () => [{ ip: '192.168.1.9', name: 'LG OLED' }], async () => []);
    mount();
    await flush();
    const button = el.querySelector('button.m-server') as HTMLButtonElement;
    expect(button).toBeTruthy();
    await act(async () => {
      button.click();
    });
    // without a catch here the rejection reaches window.onunhandledrejection, which logs an app error
    // and files a crash report for a TV that simply did not answer
    expect(h.handled).toBe(true);
    expect(h.reason).toBe('');
  });
});
