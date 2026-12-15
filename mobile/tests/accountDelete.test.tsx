// RuStore п. 5.4: the account screen deletes the account through the server, and only after the destructive
// confirm. A decline must send nothing at all.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { fakeSite, page, type FakeSite } from '../../tests/sources/fakeSite';

let site: FakeSite;
vi.mock('../src/searchContext', () => ({ phoneSourceContext: () => site.ctx }));
// the real dropDeviceTokens runs (it is what clears the session), the counter proves the screen asks for the
// native wipe and not only for the browser-side reset
const wipe = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../../src/billing/tokens', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/billing/tokens')>();
  return {
    ...real,
    withDeviceToken: (_ctx: unknown, fn: (h: { [k: string]: string }) => Promise<unknown>) => fn({}),
    dropDeviceTokens: (ctx: never, notice: never) => {
      wipe.calls++;
      return real.dropDeviceTokens(ctx, notice);
    },
  };
});

import { Account } from '../src/screens/Account';
import { billingSession, saveBillingSession } from '../../src/billing/session';
import { t } from '../../src/i18n';
import { acceptConfirm, confirmText, declineConfirm, mountConfirmHost, unmountConfirmHost } from './confirmHost';

const flush = () =>
  act(async () => {
    for (let i = 0; i < 25; i++) await Promise.resolve();
  });

const posts = () => site.calls.filter((c) => String(c.url).includes('/v1/account/delete'));

let el: HTMLElement;

beforeEach(async () => {
  localStorage.clear();
  wipe.calls = 0;
  unmountConfirmHost();
  site = fakeSite((call) => {
    if (String(call.url).includes('/v1/account/delete')) return page('{"ok":true}', call.url, 200);
    return page('{}', call.url, 200);
  });
  saveBillingSession({ token: 'legacy-token', paidUntil: 2e12, access: 'a', refresh: 'r', id: 'dev-1' } as never);
  document.body.innerHTML = '<div id="app"></div><div id="confirm"></div>';
  el = document.getElementById('app')!;
  mountConfirmHost();
  act(() => render(<Account />, el));
  await flush();
});

afterEach(() => {
  unmountConfirmHost();
  document.body.innerHTML = '';
  saveBillingSession(null);
});

describe('account deletion from the phone', () => {
  it('offers the action with a hint of what it removes', () => {
    const btn = el.querySelector('[data-delete-account]') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    expect(btn.textContent).toBe(t('settings.deleteAccount'));
    const section = el.querySelector('[data-section="delete-account"]') as HTMLElement;
    expect(section.textContent).toContain(t('settings.deleteAccountHint'));
    expect(posts()).toHaveLength(0);
  });

  it('asks first, and a decline sends nothing', async () => {
    const btn = el.querySelector('[data-delete-account]') as HTMLButtonElement;
    act(() => btn.click());
    await flush();
    expect(confirmText()).toContain(t('settings.deleteAccountAsk'));
    expect(posts()).toHaveLength(0);
    act(() => declineConfirm());
    await flush();
    expect(posts()).toHaveLength(0);
    expect(wipe.calls).toBe(0);
    expect(billingSession()).not.toBeNull();
  });

  it('posts the acknowledgement once confirmed and drops the local tokens', async () => {
    const btn = el.querySelector('[data-delete-account]') as HTMLButtonElement;
    act(() => btn.click());
    await flush();
    act(() => acceptConfirm());
    await flush();
    const calls = posts();
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0].form || {})).toContain('"ack":"true"');
    // the server killed the token pair: the phone must not keep a session it can no longer refresh
    expect(billingSession()).toBeNull();
    // and the Android Keystore copy has to go with it, not only the browser session
    expect(wipe.calls).toBe(1);
  });

  it('keeps the session and says what failed when the server refuses', async () => {
    site = fakeSite((call) => (String(call.url).includes('/v1/account/delete') ? page('{"ok":false,"error":"rate"}', call.url, 429) : page('{}', call.url, 200)));
    act(() => render(<Account />, el));
    await flush();
    const btn = el.querySelector('[data-delete-account]') as HTMLButtonElement;
    act(() => btn.click());
    await flush();
    act(() => acceptConfirm());
    await flush();
    expect(posts()).toHaveLength(1);
    expect(wipe.calls).toBe(0);
    expect(billingSession()).not.toBeNull();
    const note = el.querySelector('[data-delete-account-note]');
    expect(note).not.toBeNull();
    expect(note?.textContent).toBe(t('settings.deleteAccountBad'));
  });

  it('without a session it asks for the Telegram code and deletes with it', async () => {
    saveBillingSession(null);
    wipe.calls = 0;
    site = fakeSite((call) => {
      const url = String(call.url);
      if (url.includes('/v1/account/code')) return page('{"ok":true,"sent":true}', url, 200);
      if (url.includes('/v1/account/delete')) return page('{"ok":true}', url, 200);
      return page('{}', url, 200);
    });
    act(() => render(<Account />, el));
    await flush();
    const btn = el.querySelector('[data-delete-account]') as HTMLButtonElement;
    act(() => btn.click());
    await flush();
    act(() => acceptConfirm());
    await flush();
    // no token exists, so nothing is deleted yet: the phone asks the bot for a code instead
    expect(site.calls.filter((c) => String(c.url).includes('/v1/account/code'))).toHaveLength(1);
    expect(posts()).toHaveLength(0);
    // the server finds the account by the install id, so both requests must carry it
    const asked = site.calls.filter((c) => String(c.url).includes('/v1/account/code'))[0];
    expect((asked.opts?.headers || {})['X-Device-Id']).toBeTruthy();
    expect((asked.opts?.headers || {}).Authorization).toBeUndefined();
    const field = el.querySelector('[data-delete-code="1"] input') as HTMLInputElement;
    expect(field).not.toBeNull();
    act(() => {
      field.value = '123456';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    const apply = el.querySelector('[data-delete-code="1"] button') as HTMLButtonElement;
    act(() => apply.click());
    await flush();
    const calls = posts();
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0].form || {})).toContain('"code":"123456"');
    expect((calls[0].opts?.headers || {})['X-Device-Id']).toBeTruthy();
    expect(wipe.calls).toBe(1);
  });

  it('says so when the account is not linked to Telegram', async () => {
    saveBillingSession(null);
    site = fakeSite((call) => {
      const url = String(call.url);
      if (url.includes('/v1/account/code')) return page('{"error":"not_linked"}', url, 404);
      return page('{}', url, 200);
    });
    act(() => render(<Account />, el));
    await flush();
    const btn = el.querySelector('[data-delete-account]') as HTMLButtonElement;
    act(() => btn.click());
    await flush();
    act(() => acceptConfirm());
    await flush();
    const note = el.querySelector('[data-delete-account-note]');
    expect(note?.textContent).toBe(t('settings.deleteAccountNoTg'));
    expect(posts()).toHaveLength(0);
    expect(wipe.calls).toBe(0);
  });
});
