import { describe, expect, it } from 'vitest';
import { purgeAccount, pseudonym } from '../src/accountPurge.mjs';

const SECRET = 'unit-test-token-secret';
const ME = 'acc-1111-2222';
const OTHER = 'acc-9999';
const TID = '123456789';

function fixture() {
  return {
    settings: { adminTelegramIds: ['777'] },
    meta: { store: 1 },
    accounts: [
      { id: ME, telegramId: TID, telegramUsername: 'andrey', telegramName: 'Andrey', email: 'a@example.test', createdAt: 1, linkedDevices: ['dev-1'] },
      { id: OTHER, telegramId: '987654321', telegramUsername: 'other', email: '', createdAt: 2 },
    ],
    subscriptions: [
      { id: 'sub-mine', accountId: ME, paidUntil: 100, deviceLimit: 3, swaps: [{ id: 'sw-1', at: 1, device: 'dev-1' }], bonusSlots: [{ id: 'bs-1', count: 1, until: 2, reason: 'x', source: 'y', grantedAt: 3 }] },
      { id: 'sub-other', accountId: OTHER, paidUntil: 200, deviceLimit: 3 },
    ],
    codes: [
      { id: 'code-mine', subscriptionId: 'sub-mine', hash: 'h1', plain: 'ABCD-1234', deviceId: 'dev-1', lastIp: '203.0.113.7', revoked: false, createdAt: 1 },
      { id: 'code-other', subscriptionId: 'sub-other', hash: 'h2', plain: 'ZZZZ-0000', deviceId: 'dev-9', createdAt: 2 },
    ],
    sessions: [
      { hash: 'sess-1', codeId: 'code-mine', createdAt: 1 },
      { hash: 'sess-2', codeId: 'code-other', createdAt: 2 },
    ],
    links: [
      { token: 'link-1', accountId: ME, deviceId: 'dev-1', createdAt: 1, expiresAt: 2, usedAt: 0 },
      { token: 'link-2', accountId: OTHER, deviceId: 'dev-9', createdAt: 1, expiresAt: 2, usedAt: 0 },
    ],
    supportMessages: [
      { id: 'msg-1', telegramId: TID, text: 'hello there', direction: 'in', at: 1, via: 'bot' },
      { id: 'msg-2', telegramId: '987654321', text: 'unrelated', direction: 'in', at: 2, via: 'bot' },
    ],
    supportReplies: [{ key: 'k-1', telegramId: TID, at: 1 }],
    supportClosed: { [TID]: 12345, '987654321': 67890 },
    referralBinds: [{ friendId: ME, referrerId: OTHER, code: 'R1', boundAt: 1, deviceId: 'dev-1' }],
    referralJournal: [{ id: 'rj-1', referrerId: ME, friendId: OTHER, status: 'granted', days: 7, at: 1 }],
    payments: [{ id: 'pay-1', accountId: ME, operationId: 'op-1', amount: '199', currency: 'RUB', at: 5, confirmedBy: 'admin', label: 'new:' + ME }],
    purchases: [{ id: 'pur-1', accountId: ME, subscriptionId: 'sub-mine', kind: 'month', price: 199, at: 5, invoiceId: 'INV-777', payUrl: 'https://pay.example/777', webUrl: 'https://lk.example/777', cryptoLinks: { live: { invoiceId: 'INV-777', payUrl: 'https://pay.example/777', webUrl: 'https://lk.example/777' }, testnet: { invoiceId: 'INV-778', payUrl: 'https://pay.example/778', webUrl: 'https://lk.example/778' } } }],
    attempts: [{ id: 'att-1', accountId: ME, deviceId: 'dev-1', hash: 'h1', ok: true, reason: '', at: 5 }],
    audit: [
      { id: 'aud-1', accountId: ME, action: 'device.unbind', detail: 'device dev-1 of ' + ME, actor: { kind: 'admin', id: '777', label: 'Andy' }, at: 5, live: true },
      // unlinkDeviceTelegram writes the account into actor and detail only (logic.mjs:2444)
      { id: 'aud-2', action: 'tg_unlink', detail: ME + ' dev-1234', actor: { kind: 'user', id: ME, label: 'Andrey ' + TID }, at: 6, diff: [{ field: 'telegramId', was: TID, now: '', source: ME }] },
    ],
    donations: [{ id: 'don-1', accountId: ME, telegramId: TID, displayName: 'Andrey', showName: true, nameHidden: false, comment: 'keep it up', commentHidden: false, amountRub: 300, at: 5, payUrl: 'https://pay.example/d1', webUrl: 'https://lk.example/d1' }],
    promos: [{ id: 'promo-1', code: 'P1', days: 30, maxUses: 5, uses: [{ id: 'u-1', accountId: ME, at: 5, subscriptionId: 'sub-mine', code: 'P1' }, { id: 'u-2', accountId: OTHER, at: 6, subscriptionId: 'sub-other', code: 'P1' }] }],
    outbox: [{ id: 'ob-1', accountId: ME, kind: 'payment' }, { id: 'ob-2', accountId: OTHER, kind: 'payment' }],
  };
}

describe('purgeAccount', () => {
  it('removes everything that only existed for this account', () => {
    const { state, counts } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    expect(state.accounts.map((a) => a.id)).toEqual([OTHER]);
    expect(state.subscriptions.map((s) => s.id)).toEqual(['sub-other']);
    expect(state.codes.map((c) => c.id)).toEqual(['code-other']);
    expect(state.sessions.map((s) => s.hash)).toEqual(['sess-2']);
    expect(state.links.map((l) => l.token)).toEqual(['link-2']);
    expect(state.supportMessages.map((m) => m.id)).toEqual(['msg-2']);
    expect(state.supportReplies).toEqual([]);
    expect(Object.keys(state.supportClosed)).toEqual(['987654321']);
    expect(state.referralBinds).toEqual([]);
    expect(state.referralJournal).toEqual([]);
    expect(state.outbox.map((o) => o.id)).toEqual(['ob-2']);
    expect(counts).toMatchObject({ accounts: 1, subscriptions: 1, codes: 1, sessions: 1, links: 1, supportMessages: 1, supportReplies: 1, referrals: 2 });
  });

  it('keeps accounting rows but no longer names anyone', () => {
    const { state, pseudo } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    expect(state.payments).toHaveLength(1);
    expect(state.payments[0].accountId).toBe(pseudo);
    expect(state.payments[0].amount).toBe('199');
    expect(state.payments[0].operationId).toBe('op-1');

    expect(state.purchases[0].invoiceId).toBe('INV-777');
    expect(state.purchases[0].payUrl).toBe('');
    expect(state.purchases[0].webUrl).toBe('');

    expect(state.attempts[0].deviceId).toBe('');
    expect(state.attempts[0].accountId).toBe(pseudo);

    expect(state.audit[0].accountId).toBe(pseudo);
    expect(state.audit[0].actor).toEqual({ kind: 'anon', id: pseudo });
    expect(state.audit[0].detail).not.toContain(ME);
    expect(state.audit[0].detail).toContain(pseudo);

    expect(state.donations[0].telegramId).toBe(pseudo);
    expect(state.donations[0].displayName).toBe('');
    expect(state.donations[0].comment).toBe('');
    expect(state.donations[0].amountRub).toBe(300);

    expect(state.promos[0].uses[0].accountId).toBe(pseudo);
    expect(state.promos[0].uses[1].accountId).toBe(OTHER);
  });

  it('redacts an audit row that never stored the account id', () => {
    const { state, pseudo } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    const row = state.audit.find((a) => a.id === 'aud-2') as any;
    expect(row.accountId).toBe(pseudo);
    expect(row.actor).toEqual({ kind: 'anon', id: pseudo });
    expect(row.detail).toBe(pseudo + ' dev-1234');
    // the diff document quotes both the account and the Telegram id in its values
    expect(JSON.stringify(row.diff)).not.toContain(ME);
    expect(JSON.stringify(row.diff)).not.toContain(TID);
  });

  it('clears nested payment links and keeps the invoice ids', () => {
    const { state } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    const row = state.purchases[0];
    expect(row.invoiceId).toBe('INV-777');
    expect(row.cryptoLinks.live.invoiceId).toBe('INV-777');
    expect(row.cryptoLinks.testnet.invoiceId).toBe('INV-778');
    expect(JSON.stringify(row.cryptoLinks)).not.toContain('https://');
  });

  it('pseudonymizes the account quoted in a payment label', () => {
    const { state, pseudo } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    expect(state.payments[0].label).toBe('new:' + pseudo);
  });

  it('leaves no trace of the identifiers in the kept collections', () => {
    const { state } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    for (const name of ['payments', 'purchases', 'attempts', 'audit', 'donations', 'promos']) {
      const json = JSON.stringify(state[name]);
      expect(json, name).not.toContain(ME);
      expect(json, name).not.toContain(TID);
      expect(json, name).not.toContain('andrey');
      expect(json, name).not.toContain('a@example.test');
    }
  });

  it('does not touch anyone else', () => {
    const { state } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    expect(state.accounts.find((a) => a.id === OTHER).telegramUsername).toBe('other');
    expect(state.codes.find((c) => c.id === 'code-other').plain).toBe('ZZZZ-0000');
    expect(state.supportMessages[0].text).toBe('unrelated');
    expect(state.settings).toEqual({ adminTelegramIds: ['777'] });
  });

  it('pseudonym is stable, salted and does not carry the id', () => {
    const a = pseudonym(SECRET, ME);
    const b = pseudonym(SECRET, ME);
    expect(a).toBe(b);
    expect(a.startsWith('anon-')).toBe(true);
    expect(a).not.toContain(ME);
    expect(pseudonym('other-secret', ME)).not.toBe(a);
    expect(() => pseudonym('', ME)).toThrow(/secret/);
  });
});
