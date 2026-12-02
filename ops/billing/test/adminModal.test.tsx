/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Modal } from '../admin/src/components/modal.tsx';
import { LogDialog } from '../admin/src/components/logDialog.tsx';
import { NucDesk, SourcesDesk } from '../admin/src/panels/DeskViews.tsx';
import { CrashesDesk } from '../admin/src/panels/OpsExtra.tsx';
import { ConfirmHost } from '../admin/src/components/confirm.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let app: HTMLElement;

function render(node: ReactNode) {
  act(() => {
    root.render(node);
  });
}

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
}

function pathOf(input: RequestInfo | URL): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
}

function jsonResponse(body: unknown) {
  return { ok: true, headers: { get: () => 'application/json' }, json: async () => body };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function closeButton(): HTMLButtonElement {
  return Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Закрыть') as HTMLButtonElement;
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div><div id="toast"></div>';
  app = document.getElementById('app')!;
  root = createRoot(app);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('admin modal', () => {
  it('names the window, closes on Esc and keeps Tab inside', () => {
    const onClose = vi.fn();
    render(
      createElement(Modal, { title: 'Лог omp-billing', onClose }, createElement('button', { type: 'button' }, 'Раз'), createElement('button', { type: 'button' }, 'Два')),
    );
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.getElementById(dialog.getAttribute('aria-labelledby') || '')?.textContent).toBe('Лог omp-billing');
    expect(document.activeElement).toBe(dialog);
    expect(document.body.style.overflow).toBe('hidden');
    const buttons = Array.from(dialog.querySelectorAll('button'));
    buttons[buttons.length - 1].focus();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(buttons[0]);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('filters, refreshes and copies the log', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    const onRefresh = vi.fn();
    render(createElement(LogDialog, { title: 'Лог omp-caddy', text: 'one\nERROR two\nthree', onClose: () => {}, onRefresh }));
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const pre = dialog.querySelector('pre')!;
    expect(pre.textContent).toContain('ERROR two');
    const filter = dialog.querySelector('input') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setValue?.call(filter, 'error');
      filter.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(pre.textContent).toBe('ERROR two');
    (dialog.querySelector('button') as HTMLButtonElement).click();
    expect(onRefresh).not.toHaveBeenCalled();
    const refresh = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Обновить')!;
    refresh.click();
    expect(onRefresh).toHaveBeenCalledOnce();
    const copy = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Копировать')!;
    await act(async () => {
      copy.click();
      await Promise.resolve();
    });
    expect(write).toHaveBeenCalledWith('ERROR two');
    expect(document.getElementById('toast')?.textContent).toBe('Скопировано');
  });

  it('opens NUC logs over the page', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (path.indexOf('/admin/api/nuc/logs') >= 0) {
        return { ok: true, headers: { get: () => 'application/json' }, json: async () => ({ ok: true, lines: 'boot\nready' }) };
      }
      return {
        ok: true,
        headers: { get: () => 'application/json' },
        json: async () => ({
          containers: [{ id: 'abc', name: 'omp-billing', state: 'running', status: 'Up', cpu: 1, mem: 1048576, restart: false }],
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(NucDesk, { csrf: 'tok' })));
    await settle();
    expect(app.textContent).toContain('omp-billing');
    const logButton = Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Лог')!;
    await act(async () => {
      logButton.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Лог omp-billing');
    expect(dialog.querySelector('pre')?.textContent).toContain('boot');
    expect(Array.from(document.querySelectorAll('pre')).every((node) => dialog.contains(node))).toBe(true);
  });

  it('keeps Shift+Tab inside when the window itself holds focus', () => {
    render(
      createElement(Modal, { title: 'Лог', onClose: () => {} }, createElement('button', { type: 'button' }, 'Раз'), createElement('button', { type: 'button' }, 'Два')),
    );
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(document.activeElement).toBe(dialog);
    const buttons = Array.from(dialog.querySelectorAll('button'));
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
  });

  it('blocks the page search shortcut while the window is open', () => {
    const onPalette = vi.fn();
    window.addEventListener('keydown', onPalette);
    try {
      render(createElement(Modal, { title: 'Лог', onClose: () => {} }, createElement('input', { type: 'text' })));
      const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
      expect(onPalette).not.toHaveBeenCalled();
      act(() => {
        root.render(null);
      });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
      expect(onPalette).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener('keydown', onPalette);
    }
  });

  it('does not reopen a NUC log closed while its request runs', async () => {
    const gate = deferred<{ ok: boolean; lines: string }>();
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (pathOf(input).indexOf('/admin/api/nuc/logs') >= 0) {
        return gate.promise.then((body) => jsonResponse(body));
      }
      return Promise.resolve(
        jsonResponse({ containers: [{ id: 'abc', name: 'omp-billing', state: 'running', status: 'Up', cpu: 1, mem: 1048576, restart: false }] }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(NucDesk, { csrf: 'tok' })));
    await settle();
    const logButton = Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Лог')!;
    await act(async () => {
      logButton.click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
    await act(async () => {
      closeButton().click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => {
      gate.resolve({ ok: true, lines: 'boot\nready' });
    });
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('lets a newer NUC log win over a late reply', async () => {
    const pending: { name: string; resolve: (body: { ok: boolean; lines: string }) => void }[] = [];
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.indexOf('/admin/api/nuc/logs') >= 0) {
        const name = decodeURIComponent(path.split('name=')[1]);
        const gate = deferred<{ ok: boolean; lines: string }>();
        pending.push({ name, resolve: gate.resolve });
        return gate.promise.then((body) => jsonResponse(body));
      }
      return Promise.resolve(
        jsonResponse({
          containers: [
            { id: 'a', name: 'omp-a', state: 'running', status: 'Up', cpu: 1, mem: 1048576, restart: false },
            { id: 'b', name: 'omp-b', state: 'running', status: 'Up', cpu: 1, mem: 1048576, restart: false },
          ],
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(NucDesk, { csrf: 'tok' })));
    await settle();
    const logButtons = Array.from(app.querySelectorAll('button')).filter((b) => b.textContent === 'Лог');
    await act(async () => {
      logButtons[0].click();
    });
    await act(async () => {
      closeButton().click();
    });
    await act(async () => {
      logButtons[1].click();
    });
    expect(pending.map((p) => p.name)).toEqual(['omp-a', 'omp-b']);
    await act(async () => {
      pending[1].resolve({ ok: true, lines: 'beta' });
    });
    await settle();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Лог omp-b');
    expect(dialog.querySelector('pre')?.textContent).toContain('beta');
    await act(async () => {
      pending[0].resolve({ ok: true, lines: 'alpha' });
    });
    await settle();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Лог omp-b');
    expect(document.querySelector('[role="dialog"] pre')?.textContent).toBe('beta');
  });

  it('keeps a closed crash window from coming back with a late log', async () => {
    const gate = deferred<string>();
    const group = { id: 'g1', status: 'progress', count: 2, devices: 1, versions: ['0.30.0'], firstAt: 1, lastAt: 2, title: 'Падение при старте', regression: false, kind: 'window', platforms: [{ p: 'phone', n: 2 }], hourly: [{ t: 0, v: 2 }] };
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.indexOf('/admin/api/crashes/log') >= 0) {
        return gate.promise.then((text) => ({ ok: true, text: async () => text }));
      }
      if (path.indexOf('/admin/api/crashes/reports') >= 0) {
        return Promise.resolve(jsonResponse({ ok: true, title: group.title, occurrences: [{ id: 'r1', at: 2, version: '0.30.0', platform: 'phone', device: 'abcd1234', kind: 'window', full: true }], platforms: group.platforms, versions: group.versions, devices: 1, count: 2, firstAt: 1, lastAt: 2, status: 'progress', kind: 'window', comment: '', regression: false, draft: 'Сбой OMP' }));
      }
      return Promise.resolve(jsonResponse({ groups: [group] }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(CrashesDesk, { csrf: 'tok' })));
    await settle();
    const openButton = Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Открыть')!;
    await act(async () => {
      openButton.click();
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Падение при старте');
    await act(async () => {
      closeButton().click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => {
      gate.resolve('stack trace');
    });
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('hides triaged crashes by default and shows everything on the All filter', async () => {
    const groups = [
      { id: 'old', status: 'fixed', count: 9, devices: 8, versions: ['0.29.0'], firstAt: 1, lastAt: 9, title: 'Старая болячка', regression: false },
      { id: 'fresh', status: 'new', count: 1, devices: 1, versions: ['0.30.0'], firstAt: 8, lastAt: 10, title: 'Свежий сбой', regression: false },
      { id: 'back', status: 'fixed', count: 3, devices: 2, versions: ['0.30.1'], firstAt: 5, lastAt: 11, title: 'Вернулась', regression: true },
    ];
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({ groups }))));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(CrashesDesk, { csrf: 'tok' })));
    await settle();
    const titles = () => Array.from(app.querySelectorAll('.font-medium')).map((n) => n.textContent);
    expect(titles()).toEqual(['Вернулась', 'Свежий сбой']);
    expect(app.textContent).toContain('Неразобранное2');
    const chip = Array.from(app.querySelectorAll('button')).find((b) => (b.textContent || '').indexOf('Все') === 0)!;
    await act(async () => {
      chip.click();
    });
    expect(titles()).toContain('Старая болячка');
    const input = app.querySelector('input[aria-label="Поиск по сбоям"]') as HTMLInputElement;
    const setSearch = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setSearch?.call(input, 'болячка');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(titles()).toEqual(['Старая болячка']);
  });

  it('shows the stack of the chosen occurrence and links a prefilled issue', async () => {
    const group = {
      id: 'g9',
      status: 'new',
      count: 2,
      devices: 2,
      versions: ['0.30.0', '0.30.1'],
      firstAt: 1,
      lastAt: 2,
      title: 'Падение при старте',
      regression: false,
      kind: 'manual',
      platforms: [{ p: 'phone', n: 1 }, { p: 'tv', n: 1 }],
      hourly: [{ t: 0, v: 2 }],
    };
    const detail = {
      ok: true,
      title: group.title,
      occurrences: [
        { id: 'r2', at: 2, version: '0.30.1', platform: 'tv', device: 'beef0000', kind: 'manual', full: true },
        { id: 'r1', at: 1, version: '0.30.0', platform: 'phone', device: 'cafe0000', kind: 'window', full: false },
      ],
      platforms: group.platforms,
      versions: group.versions,
      devices: 2,
      count: 2,
      firstAt: 1,
      lastAt: 2,
      status: 'new',
      kind: 'manual',
      comment: 'упало при старте',
      regression: false,
      draft: 'Сбой OMP Падение при старте\n\nГруппа: g9',
    };
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.indexOf('/admin/api/crashes/log') >= 0) return Promise.resolve({ ok: true, text: async () => 'boom\n\nat a\nat b' });
      if (path.indexOf('/admin/api/crashes/reports') >= 0) return Promise.resolve(jsonResponse(detail));
      return Promise.resolve(jsonResponse({ groups: [group] }));
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(CrashesDesk, { csrf: 'tok' })));
    await settle();
    await act(async () => {
      Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Открыть')!.click();
    });
    await settle();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.querySelector('pre')?.textContent).toContain('at a');
    expect(dialog.textContent).toContain('упало при старте');
    expect(dialog.textContent).toContain('phone x1, tv x1');
    const select = dialog.querySelector('select') as HTMLSelectElement;
    expect(select.options).toHaveLength(2);
    expect(select.options[1].textContent).toContain('стек группы');
    const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    await act(async () => {
      setValue?.call(select, 'r1');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(dialog.querySelector('pre')?.textContent).toContain('at b');
    const href = Array.from(dialog.querySelectorAll('a'))
      .map((a) => a.getAttribute('href') || '')
      .find((h) => h.indexOf('https://github.com/spacesarmat/omp/issues/new') === 0);
    expect(href).toBeTruthy();
    expect(decodeURIComponent(href as string)).toContain('[crash] Падение при старте');
    expect(decodeURIComponent(href as string)).toContain('Группа: g9');
  });

  it('keeps the crash window open when Escape cancels the confirmation above it', async () => {
    const group = { id: 'g1', status: 'new', count: 1, devices: 1, versions: ['0.30.0'], firstAt: 1, lastAt: 2, title: 'Падение при старте', regression: false };
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.indexOf('/admin/api/crashes/log') >= 0) return Promise.resolve({ ok: true, text: async () => 'boom\n\nat a' });
      if (path.indexOf('/admin/api/crashes/reports') >= 0) return Promise.resolve(jsonResponse({ ok: true, title: group.title, occurrences: [], platforms: [], versions: group.versions, devices: 1, count: 1, firstAt: 1, lastAt: 2, status: 'new', kind: '', comment: '', regression: false, draft: 'Сбой OMP' }));
      return Promise.resolve(jsonResponse({ groups: [group] }));
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(ConfirmHost, null), createElement(CrashesDesk, { csrf: 'tok' })));
    await settle();
    await act(async () => {
      Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Открыть')!.click();
    });
    await settle();
    const dialogs = () => document.querySelectorAll('[role="dialog"]').length;
    expect(dialogs()).toBe(1);
    await act(async () => {
      Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) => b.textContent === 'Игнор')!.click();
    });
    await settle();
    expect(dialogs()).toBe(2);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(dialogs()).toBe(1);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Падение при старте');
  });

  it('does not hang the crash window when the case list request fails', async () => {
    const group = { id: 'g2', status: 'new', count: 1, devices: 1, versions: ['0.30.0'], firstAt: 1, lastAt: 2, title: 'Окно без случаев', regression: false };
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.indexOf('/admin/api/crashes/log') >= 0) return Promise.resolve({ ok: true, text: async () => 'boom\n\nat a\nat b' });
      if (path.indexOf('/admin/api/crashes/reports') >= 0) return Promise.reject(new Error('offline'));
      return Promise.resolve(jsonResponse({ groups: [group] }));
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(CrashesDesk, { csrf: 'tok' })));
    await settle();
    await act(async () => {
      Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Открыть')!.click();
    });
    await settle();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Не удалось загрузить случаи группы');
    expect(dialog.querySelector('pre')?.textContent).toContain('at a');
    expect(Array.from(dialog.querySelectorAll('button')).some((b) => b.textContent === 'Повторить')).toBe(true);
  });

  it('says the device registry is unavailable instead of claiming nobody linked a device', async () => {
    const group = { id: 'g3', status: 'new', count: 1, devices: 4, versions: ['0.30.0'], firstAt: 1, lastAt: 2, title: 'Четыре девайса', regression: false };
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.indexOf('/admin/api/crashes/users') >= 0) return Promise.resolve(jsonResponse({ ok: false, available: false, users: [], error: 'Реестр устройств недоступен' }));
      if (path.indexOf('/admin/api/crashes/log') >= 0) return Promise.resolve({ ok: true, text: async () => 'boom' });
      if (path.indexOf('/admin/api/crashes/reports') >= 0) return Promise.resolve(jsonResponse({ ok: true, title: group.title, occurrences: [], platforms: [], versions: group.versions, devices: 4, count: 1, firstAt: 1, lastAt: 2, status: 'new', kind: '', comment: '', regression: false, draft: 'x' }));
      return Promise.resolve(jsonResponse({ groups: [group] }));
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(CrashesDesk, { csrf: 'tok' })));
    await settle();
    await act(async () => {
      Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Открыть')!.click();
    });
    await settle();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    await act(async () => {
      Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Кому случилось')!.click();
    });
    await settle();
    expect(dialog.textContent).toContain('Реестр устройств недоступен');
    expect(dialog.textContent).not.toContain('Ни один девайс не привязан');
  });

  async function openCrashWithLog(log: string) {
    const group = { id: 'g4', status: 'new', count: 1, devices: 1, versions: ['0.30.0'], firstAt: 1, lastAt: 2, title: 'Лог с эмодзи', regression: false };
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.indexOf('/admin/api/crashes/log') >= 0) return Promise.resolve({ ok: true, text: async () => log });
      if (path.indexOf('/admin/api/crashes/reports') >= 0) {
        return Promise.resolve(jsonResponse({ ok: true, title: group.title, occurrences: [{ id: 'r1', at: 2, version: '0.30.0', platform: 'phone', device: 'aa', kind: 'error', full: true }], platforms: [], versions: group.versions, devices: 1, count: 1, firstAt: 1, lastAt: 2, status: 'new', kind: '', comment: '', regression: false, draft: 'Сбой OMP' }));
      }
      return Promise.resolve(jsonResponse({ groups: [group] }));
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(CrashesDesk, { csrf: 'tok' })));
    await settle();
    await act(async () => {
      Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Открыть')!.click();
    });
    await settle();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const href = Array.from(dialog.querySelectorAll('a'))
      .map((a) => a.getAttribute('href') || '')
      .find((h) => h.indexOf('https://github.com/spacesarmat/omp/issues/new') === 0);
    return { dialog, href };
  }

  // fromCharCode cannot build an emoji (0x1f600 through it is only U+F600), so these fixtures use
  // fromCodePoint: without a real surrogate pair the old slice(0, 6000) would pass the test unbroken.
  it('loads the screenshot only when the admin asks for it', async () => {
    const group = { id: 'g6', status: 'new', count: 1, devices: 1, versions: ['0.30.0'], firstAt: 1, lastAt: 2, title: 'Снимок по запросу', regression: false };
    const detail = {
      ok: true,
      title: group.title,
      occurrences: [{ id: 'r1', at: 2, version: '0.30.0', platform: 'phone', device: 'aa', kind: 'window', full: true, shot: true }],
      platforms: [],
      versions: group.versions,
      devices: 1,
      count: 1,
      firstAt: 1,
      lastAt: 2,
      status: 'new',
      kind: 'window',
      comment: '',
      regression: false,
      draft: 'Сбой OMP',
    };
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.indexOf('/admin/api/crashes/log') >= 0) return Promise.resolve({ ok: true, text: async () => 'boom' });
      if (path.indexOf('/admin/api/crashes/reports') >= 0) return Promise.resolve(jsonResponse(detail));
      return Promise.resolve(jsonResponse({ groups: [group] }));
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(CrashesDesk, { csrf: 'tok' })));
    await settle();
    await act(async () => {
      Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Открыть')!.click();
    });
    await settle();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    // Opening a text triage dialog must not push device pixels through the browser decoder.
    expect(dialog.querySelector('img')).toBeNull();
    const btn = Array.from(dialog.querySelectorAll('button')).find((b) => (b.textContent || '').indexOf('Показать снимок') === 0)!;
    expect(btn).toBeTruthy();
    await act(async () => {
      btn.click();
    });
    const img = dialog.querySelector('img') as HTMLImageElement | null;
    expect(img).toBeTruthy();
    expect(img?.getAttribute('src')).toContain('/admin/api/crashes/shot?id=g6&reportId=r1');
  });

  it('does not break the window when a real emoji straddles the cut', async () => {
    const { dialog, href } = await openCrashWithLog('a'.repeat(5999) + String.fromCodePoint(0x1f600) + 'z'.repeat(10));
    expect(dialog).toBeTruthy();
    expect(href).toBeTruthy();
    // The pair stays whole across the cut, so the decoded body carries the emoji instead of a broken half.
    expect(decodeURIComponent(href as string)).toContain('начало журнала');
    expect(decodeURIComponent(href as string)).toContain(String.fromCodePoint(0x1f600));
  });

  it('does not break the window on a lone surrogate inside the kept prefix', async () => {
    const { dialog, href } = await openCrashWithLog('x'.repeat(100) + String.fromCharCode(0xd83d) + 'y'.repeat(6100));
    expect(dialog).toBeTruthy();
    expect(dialog.querySelector('pre')?.textContent).toContain('xxxx');
    expect(href).toBeTruthy();
    expect(decodeURIComponent(href as string)).toContain('начало журнала');
  });

  it('shows the error row when the server answers the case list with ok false', async () => {
    const group = { id: 'g5', status: 'new', count: 1, devices: 1, versions: ['0.30.0'], firstAt: 1, lastAt: 2, title: 'Сервер отказал', regression: false };
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const path = pathOf(input);
      if (path.indexOf('/admin/api/crashes/log') >= 0) return Promise.resolve({ ok: true, text: async () => 'boom' });
      if (path.indexOf('/admin/api/crashes/reports') >= 0) return Promise.resolve(jsonResponse({ ok: false, error: 'read_only' }));
      return Promise.resolve(jsonResponse({ groups: [group] }));
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(createElement(QueryClientProvider, { client }, createElement(CrashesDesk, { csrf: 'tok' })));
    await settle();
    await act(async () => {
      Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Открыть')!.click();
    });
    await settle();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain('Не удалось загрузить случаи группы');
    expect(Array.from(dialog.querySelectorAll('button')).some((b) => b.textContent === 'Повторить')).toBe(true);
  });

  it('does not reopen the source check after close when a second reply lands', async () => {
    const pending: ((body: unknown) => void)[] = [];
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (pathOf(input).indexOf('/admin/api/sources/check') >= 0) {
        const gate = deferred<unknown>();
        pending.push(gate.resolve);
        return gate.promise.then((body) => jsonResponse(body));
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);
    render(createElement(SourcesDesk, { csrf: 'tok' }));
    const check = Array.from(app.querySelectorAll('button')).find((b) => b.textContent === 'Проверить сейчас')!;
    await act(async () => {
      check.click();
    });
    await act(async () => {
      check.click();
    });
    expect(pending.length).toBe(2);
    const health = [{ name: 'jackett', ok: true, latencyMs: 5 }];
    await act(async () => {
      pending[1]({ ok: true, health });
    });
    await settle();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Проверка источников');
    await act(async () => {
      closeButton().click();
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => {
      pending[0]({ ok: true, health });
    });
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('reports a failed copy when the clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    render(createElement(LogDialog, { title: 'Лог', text: 'строка', onClose: () => {} }));
    const copy = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Копировать')!;
    await act(async () => {
      copy.click();
    });
    expect(document.getElementById('toast')?.textContent).toBe('Не скопировалось');
  });
});
