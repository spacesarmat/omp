import { describe, expect, it } from 'vitest';
import { activate, createSubscription, ensureTelegramAccount } from '../src/logic.mjs';
import { createApp } from '../src/server.mjs';
import { emptyState } from '../src/state.mjs';
import { readState, testStore, writeState } from './pg';

const NOW = Date.UTC(2026, 10, 15, 9, 0, 0);
const DEV = 'd'.repeat(32);
const TID = '424242';

async function setup() {
  const store = await testStore('acctdel');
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
    const t = await setup();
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
    const t = await setup();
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
    const t = await setup();
    const before = await t.store.query('SELECT count(*)::int AS n FROM devices WHERE account_id = $1', [t.accountId]);
    expect(before.rows[0].n).toBeGreaterThan(0);
    await call(t.app, { ack: 'true' }, t.token);
    for (const table of ['devices', 'playback_progress', 'device_sync', 'device_sync_seen', 'device_sync_counters', 'device_sync_mutations']) {
      const r = await t.store.query('SELECT count(*)::int AS n FROM ' + table + ' WHERE account_id = $1', [t.accountId]);
      expect(r.rows[0].n, table).toBe(0);
    }
    const tokens = await t.store.query('SELECT count(*)::int AS n FROM refresh_tokens');
    expect(tokens.rows[0].n).toBe(0);
  });

  it('the same token cannot delete twice', async () => {
    const t = await setup();
    const first = await call(t.app, { ack: 'true' }, t.token);
    expect(first.status).toBe(200);
    const second = await call(t.app, { ack: 'true' }, t.token);
    expect(second.status).toBe(401);
  });
});
