import { describe, expect, it } from 'vitest';
import { activate, createSubscription, ensureTelegramAccount } from '../src/logic.mjs';
import { createApp } from '../src/server.mjs';
import { emptyState } from '../src/state.mjs';
import { readState, testStore, writeState } from './pg';

const NOW = Date.UTC(2026, 10, 15, 9, 0, 0);
const DEV = 'd'.repeat(32);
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
  };
  await writeState(store, state);
  // copies the state snapshot never sees: an archived support message, an archived audit row that names the
  // account only in actor and extra, an archived activation attempt and a device sync change. Plus an archived
  // row of somebody else, which must survive untouched.
  const id = opened.account.id;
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
  });

  it('the same token cannot delete twice', async () => {
    const t = await setup('adl_twice');
    const first = await call(t.app, { ack: 'true' }, t.token);
    expect(first.status).toBe(200);
    const second = await call(t.app, { ack: 'true' }, t.token);
    expect(second.status).toBe(401);
  });
});
