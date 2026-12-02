import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { render, h } from 'preact';
import { act } from 'preact/test-utils';
import { init } from '@noriginmedia/norigin-spatial-navigation';
import { AdvancedSettingsScreen } from '../../src/screens/Settings';
import { log, clearLog, logEntries } from '../../src/lib/log';
import { queueCrash, recentCrashReports, queuedCrashReports } from '../../src/report/crash';

// The TV clear button confirms through the dialog; auto-accept it in this test.
vi.mock('../../src/ui/dialog', () => ({ confirmDialog: () => Promise.resolve(true) }));

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(h(AdvancedSettingsScreen, {}), host));
  return host;
}

beforeAll(() => {
  init({ debug: false, visualDebug: false });
  if (!(Element.prototype as any).scrollIntoView) (Element.prototype as any).scrollIntoView = () => undefined;
});
afterEach(() => {
  clearLog();
  Array.from(document.body.children).forEach((c) => render(null, c));
  document.body.innerHTML = '';
});

describe('TV Settings: brief log', () => {
  it('shows an empty state', () => {
    clearLog();
    const host = mount();
    expect(host.textContent).toContain('Журнал');
    expect(host.textContent).toContain('Записей нет');
  });
  it('lists the last 20 entries newest first with level, time and area', () => {
    clearLog();
    for (let i = 0; i < 25; i++) log('error', 'search', 'сбой ' + i);
    const host = mount();
    const lines = Array.from(host.querySelectorAll('.log-line')).map((n) => n.textContent!);
    expect(lines.length).toBe(20);
    expect(lines[0]).toMatch(/^ОШИБКА \d\d:\d\d:\d\d · поиск: сбой 24$/);
    expect(lines[19]).toContain('сбой 5');
    expect(logEntries().length).toBe(25);
  });
  it('keeps an error that is still repeating inside the last 20 rows', () => {
    clearLog();
    vi.useFakeTimers();
    log('error', 'search', 'источник молчит');
    for (let i = 0; i < 21; i++) {
      vi.advanceTimersByTime(1000);
      log('info', 'app', 'событие ' + i);
    }
    vi.advanceTimersByTime(1000);
    log('error', 'search', 'источник молчит');
    vi.useRealTimers();
    const host = mount();
    const lines = Array.from(host.querySelectorAll('.log-line')).map((n) => n.textContent!);
    expect(lines.length).toBe(20);
    // by ring position this row sits at the front and is cut off; by last occurrence it is the freshest
    expect(lines[0]).toContain('источник молчит (x2)');
  });
  it('shows a folded repeat with its counter', () => {
    clearLog();
    log('error', 'search', 'источник молчит');
    log('error', 'search', 'источник молчит');
    const host = mount();
    const lines = Array.from(host.querySelectorAll('.log-line')).map((n) => n.textContent!);
    expect(lines.length).toBe(1);
    expect(lines[0]).toMatch(/^ОШИБКА \d\d:\d\d:\d\d · поиск: источник молчит \(x2\)$/);
  });
  it('has a clear button', () => {
    log('error', 'app', 'x');
    const host = mount();
    const btn = Array.from(host.querySelectorAll('.log-brief *')).find((n) => n.children.length === 0 && n.textContent === 'Очистить журнал');
    expect(btn).toBeTruthy();
    expect(btn!.closest('.row')).toBeTruthy();
  });
  it('clear also removes retained crash reports (parity with the phone)', async () => {
    clearLog();
    queueCrash({ kind: 'native', message: 'tv-clear-' + Date.now(), stack: 'at x (A.kt:1:1)', platform: 'tv' });
    expect(recentCrashReports().length).toBeGreaterThan(0);
    const host = mount();
    const btn = Array.from(host.querySelectorAll('.button')).find((n) => (n.textContent || '').includes('Очистить журнал')) as HTMLElement | undefined;
    expect(btn).toBeTruthy();
    await act(async () => {
      btn!.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(recentCrashReports().length).toBe(0);
    expect(queuedCrashReports().length).toBe(0);
  });
});
