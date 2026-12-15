import { describe, expect, it } from 'vitest';
import { activate, createSubscription, ensureTelegramAccount } from '../src/logic.mjs';
import { deviceKey } from '../src/desk.mjs';
import { createApp } from '../src/server.mjs';
import { emptyState } from '../src/state.mjs';
import { readState, testStore, writeState } from './pg';

const NOW = Date.UTC(2026, 10, 15, 9, 0, 0);
const DEV = 'd'.repeat(32);
const OLD_DEV = 'c'.repeat(32);
const TID = '424242';

async function setup(tag) {
  const store = await testStore(tag || 'acctdel');
  let state = emptyState();
  state.settings.periodDays = 30;
  const opened = ensureTelegramAccount(state, TID, NOW);
  const created = createSubscription(opened.state, { accountId: opened.account.id, now: NOW, days: 30 });
  const act = activate(created.state, { code: created.result.code, deviceId: DEV, now: NOW });
  state = act.state;
  // an accounting row that must survive the deletion, and a support thread that must not
  state = {
    ...state,
    payments: [{ id: 'pay-1', accountId: opened.account.id, operationId: 'op-1', amount: '150', currency: 'RUB', at: NOW }],
    supportMessages: [{ id: 'msg-1', telegramId: TID, text: 'my invoice please', direction: 'in', at: NOW, via: 'bot' }],
    // documents the collections spec does not know: they are stored in legacy_state
    webhooks: [{ id: 'wh-1', kind: 'missing', operationId: 'op-9', label: 'new:' + opened.account.id, amount: '150', at: NOW }],
    subsFindings: { [opened.account.id]: { rows: [{ subId: 'sub-1', hash: 'ab12' }] }, 'acc-keep': { rows: [{ subId: 'sub-2', hash: 'cd34' }] } },
    deskEvents: [
      { name: 'open', at: NOW, key: 'dk-1', accountId: opened.account.id, version: '0.30.5' },
      { name: 'open', at: NOW, key: 'dk-2', accountId: 'acc-keep', version: '0.30.4' },
    ],
    deskVersions: {
      'dk-1': { version: '0.30.5', at: NOW, accountId: opened.account.id },
      'dk-2': { version: '0.30.4', at: NOW, accountId: 'acc-keep' },
    },
    crashReports: [
      { id: 'cr-1', groupId: 'g1', device: deviceKey(DEV), at: NOW, message: 'boom ' + opened.account.id },
      { id: 'cr-2', groupId: 'g1', device: deviceKey('other-device'), at: NOW, message: 'unrelated' },
      // a device that was unbound later: neither codes nor linkedDevices name it anymore, only the registry
      { id: 'cr-old', groupId: 'g-old', device: deviceKey(OLD_DEV).slice(0, 16), at: NOW, comment: 'call alice@example.test' },
      // the same phone reactivated under another account after the second unbind: that report is not ours
      { id: 'cr-after', groupId: 'g-old', device: deviceKey(OLD_DEV).slice(0, 16), at: NOW + 60000, comment: 'next owner' },
      // the phone came back to this account once more: the report of that period must go too
      { id: 'cr-second', groupId: 'g-old', device: deviceKey(OLD_DEV).slice(0, 16), at: NOW + 25000, comment: 'second binding of alice' },
    ],
    crashGroups: [
      { id: 'g1', count: 2, devices: [deviceKey(DEV), deviceKey('other-device')], occurrences: [{ id: 'cr-1', device: deviceKey(DEV) }] },
      {
        id: 'g-old',
        count: 2,
        devices: [deviceKey(OLD_DEV).slice(0, 16)],
        occurrences: [
          { id: 'cr-old', device: deviceKey(OLD_DEV).slice(0, 16), at: NOW },
          { id: 'cr-second', device: deviceKey(OLD_DEV).slice(0, 16), at: NOW + 25000 },
          { id: 'cr-after', device: deviceKey(OLD_DEV).slice(0, 16), at: NOW + 60000 },
        ],
        comment: 'call alice@example.test',
        title: 'call alice@example.test',
      },
    ],
  };
  await writeState(store, state);
  // copies the state snapshot never sees: an archived support message, an archived audit row that names the
  // account only in actor and extra, an archived activation attempt and a device sync change. Plus an archived
  // row of somebody else, which must survive untouched.
  const id = opened.account.id;
  await store.query(
    'INSERT INTO devices (id, subscription_id, account_id, code_id, device_id, created_at, bound_at, last_seen_at, last_ip_net, status, revoked_at) VALUES ($1, $2, $3, $4, $5, 1, 1, 1, $6, $7, $8)',
    ['row-revoked', 'sub-revoked', id, 'code-revoked', OLD_DEV, '', 'revoked', NOW + 10000],
  );
  // the same phone was bound to this account a second time and unbound again
  await store.query(
    'INSERT INTO devices (id, subscription_id, account_id, code_id, device_id, created_at, bound_at, last_seen_at, last_ip_net, status, revoked_at) VALUES ($1, $2, $3, $4, $5, 1, $6, 1, $7, $8, $9)',
    ['row-revoked-2', 'sub-revoked-2', id, 'code-revoked-2', OLD_DEV, NOW + 20000, '', 'revoked', NOW + 30000],
  );
  await store.query(
    "INSERT INTO support_messages (id, telegram_id, text, direction, at, via, ord, extra, live) VALUES ('msg-old', $1, 'old thread text', 'in', 1, 'bot', 901, '{}', false)",
    [TID],
  );
  await store.query(
    "INSERT INTO audit (id, at, action, detail, account_id, actor, ord, extra, live) VALUES ('aud-old', 1, 'tg_unlink', '', NULL, $1::jsonb, 902, $2::jsonb, false)",
    [JSON.stringify({ kind: 'user', id, label: 'Andrey ' + TID }), JSON.stringify({ diff: [{ field: 'telegramId', was: TID, now: '', source: id }] })],
  );
  await store.query(
    "INSERT INTO audit (id, at, action, detail, account_id, actor, ord, extra, live) VALUES ('aud-keep', 2, 'tg_unlink', 'other account', 'acc-other', '{\"kind\":\"admin\",\"id\":\"777\",\"label\":\"Andy\"}', 903, '{}', false)",
  );
  await store.query(
    "INSERT INTO activation_attempts (id, at, hash, device_id, ok, reason, account_id, ord, extra, live) VALUES ('att-old', 1, 'h9', 'dev-old', true, '', $1, 904, '{}', false)",
    [id],
  );
  await store.query(
    "INSERT INTO device_sync_changes (account_id, revision, record_id, kind, rec_key, body, updated_at, device_id, deleted, mutation_id, created_at) VALUES ($1, 1, 'rec-1', 'torrent', 'k', '{\"title\":\"my hidden list\"}', 1, 'dev-1', false, 'm-1', 1)",
    [id],
  );
  const app = createApp(store, async () => ({ ok: true, status: 200, text: async () => '', json: async () => ({}) }), { env: {} });
  return { store, app, accountId: opened.account.id, token: act.result.token };
}

function mockRes() {
  return {
    status: 0,
    headers: {} as Record<string, string>,
    body: '',
    writeHead(status: number, headers?: Record<string, string>) {
      this.status = status;
      if (headers) Object.assign(this.headers, headers);
    },
    setHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value;
    },
    end(buf?: Buffer | string) {
      this.body = Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf || '');
    },
  };
}

async function call(app: (req: unknown, res: unknown) => Promise<void>, body: unknown, auth?: string) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  const res = mockRes();
  await app(
    {
      method: 'POST',
      url: '/v1/account/delete',
      headers: {
        'x-forwarded-proto': 'https',
        'content-type': 'application/json',
        'x-forwarded-for': '95.24.113.9',
        ...(auth ? { authorization: 'Bearer ' + auth, 'x-device-id': DEV } : {}),
      },
      socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() {
        if (payload) yield Buffer.from(payload);
      },
    },
    res,
  );
  let data: any = null;
  try {
    data = JSON.parse(res.body);
  } catch {
    data = res.body;
  }
  return { status: res.status, data };
}

describe('POST /v1/account/delete', () => {
  it('refuses an unconfirmed or unauthenticated request', async () => {
    const t = await setup('adlauth');
    const noAck = await call(t.app, {}, t.token);
    expect(noAck.status).toBe(400);
    const anon = await call(t.app, { ack: 'true' });
    expect(anon.status).toBe(401);
    const forged = await call(t.app, { ack: 'true' }, 'not-a-token');
    expect(forged.status).toBe(401);
    const state = await readState(t.store);
    expect(state.accounts.some((a: { id: string }) => a.id === t.accountId)).toBe(true);
  });

  it('deletes the account and keeps the payment row without the identifier', async () => {
    const t = await setup('adldel');
    const res = await call(t.app, { ack: 'true' }, t.token);
    expect(res.status).toBe(200);
    const state = await readState(t.store);
    expect(state.accounts.some((a: { id: string }) => a.id === t.accountId)).toBe(false);
    expect(state.subscriptions.some((s: { accountId: string }) => s.accountId === t.accountId)).toBe(false);
    expect(state.codes.length).toBe(0);
    expect(state.supportMessages.length).toBe(0);
    // accounting survives, pseudonymous
    expect(state.payments).toHaveLength(1);
    expect(state.payments[0].amount).toBe('150');
    expect(state.payments[0].accountId).not.toBe(t.accountId);
    expect(String(state.payments[0].accountId).startsWith('anon-')).toBe(true);
    const auditActions = state.audit.map((a: { action: string }) => a.action);
    expect(auditActions).toContain('account.delete');
    const json = JSON.stringify(state);
    expect(json).not.toContain(t.accountId);
    expect(json).not.toContain(TID);
  });

  it('drops the rows that live outside the state snapshot', async () => {
    const t = await setup('adlsync');
    const before = await t.store.query('SELECT count(*)::int AS n FROM devices WHERE account_id = $1', [t.accountId]);
    expect(before.rows[0].n).toBeGreaterThan(0);
    // an archived support message and an archived audit row: writeDiff only marks such rows not live, so the
    // state pass cannot see them and only SQL can
    const archived = await t.store.query('SELECT count(*)::int AS n FROM support_messages WHERE telegram_id = $1 AND NOT live', [TID]);
    expect(archived.rows[0].n).toBe(1);
    await call(t.app, { ack: 'true' }, t.token);
    for (const table of ['devices', 'playback_progress', 'device_sync', 'device_sync_seen', 'device_sync_counters', 'device_sync_mutations', 'device_sync_changes']) {
      const r = await t.store.query('SELECT count(*)::int AS n FROM ' + table + ' WHERE account_id = $1', [t.accountId]);
      expect(r.rows[0].n, table).toBe(0);
    }
    const tokens = await t.store.query('SELECT count(*)::int AS n FROM refresh_tokens');
    expect(tokens.rows[0].n).toBe(0);
    const support = await t.store.query('SELECT count(*)::int AS n FROM support_messages WHERE telegram_id = $1', [TID]);
    expect(support.rows[0].n).toBe(0);
    const attempts = await t.store.query("SELECT count(*)::int AS n FROM activation_attempts WHERE account_id = $1 OR device_id = 'dev-old'", [t.accountId]);
    expect(attempts.rows[0].n).toBe(0);
    // the archived audit row named the account in actor and extra only, and the person through the Telegram id
    const audit = await t.store.query(
      "SELECT count(*)::int AS n FROM audit WHERE account_id = $1 OR actor->>'id' = $1 OR actor->>'label' LIKE $3 OR detail LIKE '%' || $1 || '%' OR detail LIKE '%' || $2 || '%' OR extra::text LIKE '%' || $1 || '%' OR extra::text LIKE '%' || $2 || '%'",
      [t.accountId, TID, '%Andrey%'],
    );
    expect(audit.rows[0].n).toBe(0);
    // somebody else's archived row is still there: the purge matches this account, not the whole table
    const kept = await t.store.query('SELECT detail, account_id FROM audit WHERE id = $1', ['aud-keep']);
    expect(kept.rows[0].account_id).toBe('acc-other');
    expect(kept.rows[0].detail).toBe('other account');
    // state documents that have no collection table are cleaned too
    const after = await readState(t.store);
    expect(Object.keys(after.subsFindings)).toEqual(['acc-keep']);
    expect(after.deskEvents.map((e: { key: string }) => e.key)).toEqual(['dk-2']);
    expect(Object.keys(after.deskVersions)).toEqual(['dk-2']);
    expect(after.crashReports.map((r: { id: string }) => r.id)).toEqual(['cr-2', 'cr-after']);
    expect(after.crashGroups[0].devices).toEqual([deviceKey('other-device')]);
    expect(JSON.stringify(after.crashGroups[0].occurrences)).not.toContain(deviceKey(DEV));
    // the unbound device lives only in the registry: its report from this account's period goes, the report the
    // same phone sent after it moved to another account stays
    expect(after.crashReports.map((r: { id: string }) => r.id)).not.toContain('cr-old');
    expect(after.crashReports.map((r: { id: string }) => r.id)).toContain('cr-after');
    const gOld = after.crashGroups.find((g: { id: string }) => g.id === 'g-old') as any;
    expect(gOld.occurrences.map((o: { id: string }) => o.id)).toEqual(['cr-after']);
    expect(gOld.devices).toEqual([deviceKey(OLD_DEV).slice(0, 16)]);
    // the sample is re-taken from the surviving report, so the next owner can still debug the fault
    expect(gOld.comment).toBe('next owner');
    expect(JSON.stringify(gOld)).not.toContain('alice@example.test');
    // the webhook label is gone from the table as well, so a later write cannot bring the id back
    const hooks = await t.store.query('SELECT label FROM webhook_problems WHERE id = $1', ['wh-1']);
    expect(String(hooks.rows[0].label)).not.toContain(t.accountId);
    expect(String(hooks.rows[0].label)).toContain('anon-');
  });

  it('the same token cannot delete twice', async () => {
    const t = await setup('adl_twice');
    const first = await call(t.app, { ack: 'true' }, t.token);
    expect(first.status).toBe(200);
    const second = await call(t.app, { ack: 'true' }, t.token);
    expect(second.status).toBe(401);
  });
});

/**
 * An account that never had a subscription has no device token, so the deletion is confirmed by the code the
 * bot sends to the linked Telegram chat. These cases use their own IP and device: the rate buckets are
 * process-wide, and the suite above already spent the shared ones.
 */
describe('deletion by a Telegram code', () => {
  const TID2 = '515151';
  const DEV2 = 'e'.repeat(32);
  const IP2 = '95.24.113.77';

  async function linkOnly(tag: string, dev = DEV2, deliver = true) {
    const store = await testStore(tag);
    const opened = ensureTelegramAccount(emptyState(), TID2, NOW);
    let state = {
      ...opened.state,
      settings: { ...opened.state.settings, botToken: 'bot-token' },
      accounts: opened.state.accounts.map((a: { id: string }) => (a.id === opened.account.id ? { ...a, linkedDevices: [dev] } : a)),
    };
    await writeState(store, state);
    const letters: string[] = [];
    const app = createApp(
      store,
      async (_req: unknown, init?: { body?: string }) => {
        letters.push(String((init && init.body) || ''));
        // telegramSend counts a delivery only when Bot API returned a message id (server.mjs:945)
        const body = deliver ? '{"ok":true,"result":{"message_id":7}}' : '{"ok":false,"description":"bot was blocked by the user"}';
        return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
      },
      { env: {} },
    );
    return { store, app, letters, dev, accountId: opened.account.id };
  }

  async function post(t: { app: (req: unknown, res: unknown) => Promise<void>; dev: string }, path: string, body: unknown) {
    const res = mockRes();
    await t.app(
      {
        method: 'POST',
        url: path,
        headers: {
          'x-forwarded-proto': 'https',
          'content-type': 'application/json',
          'x-forwarded-for': IP2,
          'x-device-id': t.dev,
        },
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() {
          yield Buffer.from(JSON.stringify(body));
        },
      },
      res,
    );
    let data: any = null;
    try {
      data = JSON.parse(res.body);
    } catch {
      data = res.body;
    }
    return { status: res.status, data };
  }

  it('asks the bot for a code and deletes the account with it', async () => {
    const t = await linkOnly('adlc_ok');
    const asked = await post(t, '/v1/account/code', {});
    expect(asked.status).toBe(200);
    expect(asked.data.sent).toBe(true);
    expect(t.letters.length).toBe(1);
    const letter = JSON.parse(t.letters[0]) as { chat_id?: string; text?: string };
    expect(letter.chat_id).toBe(TID2);
    const digits = String((String(letter.text).match(/(\d{6})/) || [])[1] || '');
    expect(digits).toHaveLength(6);
    expect(digits).not.toBe(TID2);
    const state = await readState(t.store);
    expect(Object.keys(state.deleteCodes || {})).toEqual([t.accountId]);
    const gone = await post(t, '/v1/account/delete', { ack: 'true', code: digits });
    expect(gone.status).toBe(200);
    const after = await readState(t.store);
    expect(after.accounts.some((a: { id: string }) => a.id === t.accountId)).toBe(false);
    // the code is single-use and dies with the account
    expect(Object.keys(after.deleteCodes || {})).toEqual([]);
  });

  it('refuses a wrong code and keeps the account', async () => {
    const t = await linkOnly('adlc_bad');
    const asked = await post(t, '/v1/account/code', {});
    expect(asked.status).toBe(200);
    const wrong = await post(t, '/v1/account/delete', { ack: 'true', code: '000000' });
    expect(wrong.status).toBe(401);
    expect(wrong.data.error).toBe('bad_code');
    const state = await readState(t.store);
    expect(state.accounts.some((a: { id: string }) => a.id === t.accountId)).toBe(true);
    expect(state.deleteCodes[t.accountId].tries).toBe(1);
  });

  it('refuses a device that no account links to', async () => {
    const t = await linkOnly('adlc_dev');
    const res = await t.app(
      {
        method: 'POST',
        url: '/v1/account/code',
        headers: { 'x-forwarded-proto': 'https', 'content-type': 'application/json', 'x-forwarded-for': '95.24.113.88', 'x-device-id': 'f'.repeat(32) },
        socket: { remoteAddress: '127.0.0.1' },
        async *[Symbol.asyncIterator]() {
          yield Buffer.from('{}');
        },
      },
      mockRes(),
    );
    expect(res).toBeUndefined();
    expect(t.letters.length).toBe(0);
    const state = await readState(t.store);
    expect(Object.keys(state.deleteCodes || {})).toEqual([]);
  });

  it('drops the code after its lifetime', async () => {
    const t = await linkOnly('adlc_ttl');
    const asked = await post(t, '/v1/account/code', {});
    expect(asked.status).toBe(200);
    const at = (await readState(t.store)).deleteCodes[t.accountId].at;
    await t.store.update((cur: any) => ({ state: { ...cur, deleteCodes: { [t.accountId]: { ...cur.deleteCodes[t.accountId], at: at - 11 * 60 * 1000 } } }, result: true }));
    const late = await post(t, '/v1/account/delete', { ack: 'true', code: '123456' });
    expect(late.status).toBe(401);
    expect(late.data.error).toBe('expired');
  });

  it('says the letter was not delivered instead of claiming a sent code', async () => {
    const t = await linkOnly('adlc_blocked', 'a'.repeat(32), false);
    const asked = await post(t, '/v1/account/code', {});
    expect(asked.status).toBe(502);
    expect(asked.data.error).toBe('send_failed');
    expect(t.letters.length).toBe(1);
  });
});
