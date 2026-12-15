import { describe, expect, it } from 'vitest';
import { accountCrashOwners, purgeAccount, pseudonym } from '../src/accountPurge.mjs';
import { deviceKey } from '../src/desk.mjs';

const SECRET = 'unit-test-token-secret';
const ME = 'acc-1111-2222';
const OTHER = 'acc-9999';
const TID = '123456789';

function fixture() {
  return {
    settings: { adminTelegramIds: ['777'] },
    meta: { store: 1 },
    accounts: [
      { id: ME, telegramId: TID, telegramUsername: 'andrey', telegramName: 'Andrey', email: 'a@example.test', createdAt: 1, linkedDevices: ['dev-1', 'dev-7'] },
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
      // the admin panel logs an issued code without accountId, the id sits in detail (server.mjs:2553)
      { id: 'aud-3', action: 'issue', detail: ME, actor: { kind: 'admin', id: '777', label: 'Andy' }, at: 7 },
      // a longer Telegram id that contains this one as a substring must not be rewritten
      { id: 'aud-4', accountId: OTHER, action: 'support', detail: 'telegram 1' + TID + '0 asked', actor: { kind: 'admin', id: '777', label: 'Andy' }, at: 8 },
    ],
    webhooks: [
      { id: 'wh-1', kind: 'missing', operationId: 'op-9', label: 'new:' + ME, amount: '199', at: 5 },
      { id: 'wh-2', kind: 'missing', operationId: 'op-8', label: 'new:' + OTHER, amount: '99', at: 6 },
    ],
    subsFindings: { [ME]: { rows: [{ subId: 'sub-mine', hash: 'ab12' }], announced: {} }, [OTHER]: { rows: [{ subId: 'sub-other', hash: 'cd34' }] } },
    deskEvents: [
      { name: 'open', at: 1, key: 'dk-1', accountId: ME, version: '0.30.5' },
      { name: 'open', at: 2, key: 'dk-2', accountId: OTHER, version: '0.30.4' },
    ],
    deskVersions: { 'dk-1': { version: '0.30.5', at: 1, accountId: ME }, 'dk-2': { version: '0.30.4', at: 2, accountId: OTHER } },
    crashReports: [
      { id: 'cr-1', groupId: 'g1', device: 'abcd1234ef567890', at: 1, message: 'boom of ' + ME },
      { id: 'cr-2', groupId: 'g1', device: 'ffff000011112222', at: 2, message: 'other boom' },
    ],
    crashGroups: [
      { id: 'g1', count: 2, devices: ['abcd1234ef567890', 'ffff000011112222'], occurrences: [{ id: 'cr-1', device: 'abcd1234ef567890' }, { id: 'cr-2', device: 'ffff000011112222' }] },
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
    // the admin who performed the action is not the deleted person: their attribution stays
    expect(state.audit[0].actor).toEqual({ kind: 'admin', id: '777', label: 'Andy' });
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
    const { state } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET, crashHashes: ['abcd1234ef567890'] });
    for (const name of [
      'payments',
      'purchases',
      'attempts',
      'audit',
      'webhooks',
      'donations',
      'promos',
      'subsFindings',
      'deskEvents',
      'deskVersions',
      'crashReports',
      'crashGroups',
    ]) {
      const json = JSON.stringify(state[name]);
      expect(json, name).not.toContain(ME);
      // the fixture keeps one longer Telegram id on purpose, so only a standalone id counts as a leak
      expect(new RegExp('(?<!\\d)' + TID + '(?!\\d)').test(json), name + ' telegram id').toBe(false);
      expect(json, name).not.toContain('andrey');
      expect(json, name).not.toContain('a@example.test');
    }
  });

  it('does not rewrite a Telegram id that merely contains this one', () => {
    const { state } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    const row = state.audit.find((a) => a.id === 'aud-4') as any;
    expect(row.detail).toBe('telegram 1' + TID + '0 asked');
    expect(row.accountId).toBe(OTHER);
    expect(row.actor).toEqual({ kind: 'admin', id: '777', label: 'Andy' });
  });

  it('redacts an audit row that stores the id only in detail', () => {
    const { state, pseudo } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    const row = state.audit.find((a) => a.id === 'aud-3') as any;
    expect(row.detail).toBe(pseudo);
    expect(row.actor).toEqual({ kind: 'admin', id: '777', label: 'Andy' });
  });

  it('pseudonymizes the webhook cache too, because the store caches the state it was given', () => {
    const { state, pseudo } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    expect(state.webhooks.find((w) => w.id === 'wh-1').label).toBe('new:' + pseudo);
    expect(state.webhooks.find((w) => w.id === 'wh-2').label).toBe('new:' + OTHER);
  });

  it('drops the account from the documents that live outside the collections spec', () => {
    const { state, counts } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    expect(Object.keys(state.subsFindings)).toEqual([OTHER]);
    expect(state.subsFindings[OTHER].rows[0].subId).toBe('sub-other');
    expect(state.deskEvents.map((e) => e.key)).toEqual(['dk-2']);
    expect(Object.keys(state.deskVersions)).toEqual(['dk-2']);
    expect(counts).toMatchObject({ findings: 1, deskEvents: 1 });
  });

  it('unlinks the crash reports of this account devices', () => {
    const { state, counts } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET, crashHashes: ['abcd1234ef567890'] });
    expect(state.crashReports.map((r) => r.id)).toEqual(['cr-2']);
    expect(state.crashGroups[0].devices).toEqual(['ffff000011112222']);
    expect(state.crashGroups[0].occurrences.map((o) => o.id)).toEqual(['cr-2']);
    // the aggregate counters are not personal data and stay
    expect(state.crashGroups[0].count).toBe(2);
    expect(counts.crashReports).toBe(1);
  });

  it('keeps crash reports when the caller passes no device hashes', () => {
    const { state } = purgeAccount(fixture(), { accountId: ME, telegramId: TID, secret: SECRET });
    expect(state.crashReports.map((r) => r.id)).toEqual(['cr-1', 'cr-2']);
  });

  it('collects crash hashes from codes, links and the Telegram link list', () => {
    const hashes = accountCrashOwners(fixture(), ME, []).hashes;
    expect(hashes).toContain(deviceKey('dev-1'));
    // an account without a subscription has no codes at all: linkedDevices is its only device source
    expect(hashes).toContain(deviceKey('dev-7'));
    expect(hashes).not.toContain(deviceKey('dev-9'));
  });

  it('filters occurrences and clears the sample even when the device never entered the group list', () => {
    const st = fixture();
    // crashIn.mjs caps group.devices at 200 while occurrences keep coming
    st.crashReports = [{ id: 'cr-1', groupId: 'g1', device: 'abcd1234ef567890', at: 5, comment: 'contact alice@example.test', stack: 'at the deleted device', message: 'boom ' + ME }];
    st.crashGroups = [
      { id: 'g1', count: 3, devices: ['ffff000011112222'], occurrences: [{ id: 'cr-1', device: 'abcd1234ef567890' }], comment: 'contact alice@example.test', stack: 'at the deleted device', title: 'boom ' + ME },
    ];
    const { state } = purgeAccount(st, { accountId: ME, telegramId: TID, secret: SECRET, crashHashes: ['abcd1234ef567890'] });
    expect(state.crashReports).toEqual([]);
    const g = state.crashGroups[0];
    expect(g.occurrences).toEqual([]);
    expect(g.devices).toEqual(['ffff000011112222']);
    expect(JSON.stringify(g)).not.toContain(ME);
    expect(JSON.stringify(g)).not.toContain('alice@example.test');
    expect(g.comment).toBe('');
    expect(g.stack).toBe('');
    expect(g.title).toBe('сбой');
    expect(g.count).toBe(3);
  });

  it('splits registry history into owned and lost devices', () => {
    const owners = accountCrashOwners(fixture(), ME, [
      { device_id: 'dev-revoked', status: 'revoked', bound_at: 200, revoked_at: 500 },
      { device_id: 'dev-active', status: 'active', bound_at: 10, revoked_at: 0 },
    ]);
    expect(owners.hashes).toContain(deviceKey('dev-active'));
    expect(owners.hashes).toContain(deviceKey('dev-7'));
    expect(owners.hashes).not.toContain(deviceKey('dev-revoked'));
    expect(owners.past).toEqual([{ hash: deviceKey('dev-revoked').slice(0, 16), from: 200, until: 500 }]);
  });

  it('keeps every ownership period of a rebound phone', () => {
    const st = fixture();
    const lost = deviceKey('dev-rebound').slice(0, 16);
    st.crashReports = [
      { id: 'r-first', groupId: 'g3', device: lost, at: 300, comment: 'first binding' },
      { id: 'r-gap', groupId: 'g3', device: lost, at: 700, comment: 'unbound then taken by another account' },
      { id: 'r-second', groupId: 'g3', device: lost, at: 1300, comment: 'second binding' },
    ];
    st.crashGroups = [{ id: 'g3', count: 3, devices: [lost], occurrences: [{ id: 'r-gap', device: lost, at: 700 }] }];
    const { state } = purgeAccount(st, {
      accountId: ME,
      telegramId: TID,
      secret: SECRET,
      crashHashes: [],
      crashPast: [
        { hash: lost, from: 200, until: 500 },
        { hash: lost, from: 1200, until: 1500 },
      ],
    });
    expect(state.crashReports.map((r) => r.id)).toEqual(['r-gap']);
    const g = state.crashGroups[0] as any;
    expect(g.occurrences).toEqual([{ id: 'r-gap', device: lost, at: 700 }]);
    expect(g.comment).toBe('unbound then taken by another account');
    expect(JSON.stringify(state)).not.toContain('first binding');
    expect(JSON.stringify(state)).not.toContain('second binding');
  });

  it('keeps the reports a moved phone sent under its new owner', () => {
    const st = fixture();
    const lost = deviceKey('dev-revoked').slice(0, 16);
    st.crashReports = [
      { id: 'r-own', groupId: 'g2', device: lost, at: 100, comment: 'call alice@example.test' },
      { id: 'r-next', groupId: 'g2', device: lost, at: 900, comment: 'other owner text' },
    ];
    st.crashGroups = [{ id: 'g2', count: 2, devices: [lost], occurrences: [{ id: 'r-own', device: lost, at: 100 }, { id: 'r-next', device: lost, at: 900 }] }];
    const { state } = purgeAccount(st, {
      accountId: ME,
      telegramId: TID,
      secret: SECRET,
      crashHashes: [],
      crashPast: [{ hash: lost, until: 500 }],
    });
    expect(state.crashReports.map((r) => r.id)).toEqual(['r-next']);
    const g = state.crashGroups[0] as any;
    expect(g.occurrences.map((o) => o.id)).toEqual(['r-next']);
    // the device belongs to the next owner now, so its hash stays in the group list
    expect(g.devices).toEqual([lost]);
    expect(g.comment).toBe('other owner text');
    expect(JSON.stringify(g)).not.toContain('alice@example.test');
  });

  it('clears the sample of a group whose report already left the ring', () => {
    const st = fixture();
    // the 40-report ring pushed the person's report out, but the group still names the device hash
    st.crashReports = [{ id: 'cr-2', groupId: 'g1', device: 'ffff000011112222', at: 9, comment: 'kept', stack: 'at another device', message: 'another boom' }];
    st.crashGroups = [
      { id: 'g9', count: 5, devices: ['abcd1234ef567890', 'ffff000011112222'], occurrences: [{ id: 'cr-old', device: 'abcd1234ef567890' }], comment: 'contact alice@example.test', stack: 'old stack of ' + ME, title: 'boom ' + ME },
    ];
    const { state } = purgeAccount(st, { accountId: ME, telegramId: TID, secret: SECRET, crashHashes: ['abcd1234ef567890'] });
    const g = state.crashGroups.find((x) => x.id === 'g9') as any;
    expect(g.devices).toEqual(['ffff000011112222']);
    expect(g.occurrences).toEqual([]);
    expect(g.comment).toBe('');
    expect(g.stack).toBe('');
    expect(g.title).toBe('сбой');
    expect(g.count).toBe(5);
    expect(JSON.stringify(g)).not.toContain(ME);
    expect(JSON.stringify(g)).not.toContain('alice@example.test');
  });

  it('re-takes the group sample from a surviving report', () => {
    const st = fixture();
    st.crashReports = [
      { id: 'cr-1', groupId: 'g1', device: 'abcd1234ef567890', at: 5, comment: 'mine', stack: 'at the deleted device', message: 'boom ' + ME },
      { id: 'cr-2', groupId: 'g1', device: 'ffff000011112222', at: 9, comment: 'kept', stack: 'at another device', message: 'another boom' },
    ];
    st.crashGroups = [{ id: 'g1', count: 2, devices: ['abcd1234ef567890'], occurrences: [], comment: 'mine', stack: 'at the deleted device', title: 'boom ' + ME }];
    const { state } = purgeAccount(st, { accountId: ME, telegramId: TID, secret: SECRET, crashHashes: ['abcd1234ef567890'] });
    const g = state.crashGroups[0];
    expect(g.comment).toBe('kept');
    expect(g.stack).toBe('at another device');
    expect(g.title).toBe('another boom');
    expect(JSON.stringify(g)).not.toContain(ME);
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
