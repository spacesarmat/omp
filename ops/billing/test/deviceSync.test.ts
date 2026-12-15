import { describe, expect, it } from 'vitest';
import { applySync, createSyncStore, maySync, parseSyncBody, syncAudience } from '../src/deviceSync.mjs';
import { createSubscription, deviceCode } from '../src/logic.mjs';
import { createApp } from '../src/server.mjs';
import { readState, testStore, writeState } from './pg';

const DEV_A = 'a'.repeat(32);
const DEV_B = 'b'.repeat(32);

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

async function call(
  app: (req: unknown, res: unknown) => Promise<void>,
  method: string,
  path: string,
  opts: { json?: unknown; headers?: Record<string, string> } = {},
) {
  const payload = opts.json === undefined ? '' : JSON.stringify(opts.json);
  const req = {
    method,
    url: path,
    headers: {
      'x-forwarded-proto': 'https',
      'content-type': opts.json === undefined ? '' : 'application/json',
      ...(opts.headers || {}),
    },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (payload) yield Buffer.from(payload);
    },
  };
  const res = mockRes();
  await app(req, res);
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(res.body) as Record<string, unknown>;
  } catch (e) {
    data = {};
  }
  return { status: res.status, data };
}

async function tokenFor(app: (req: unknown, res: unknown) => Promise<void>, file: Awaited<ReturnType<typeof testStore>>, accountId: string, deviceId: string) {
  const now = Date.now();
  // a sync write belongs to an account row: deviceSyncV2.mjs refuses one when the owner is gone
  await file.query('INSERT INTO accounts (id, ord) VALUES ($1, 1) ON CONFLICT (id) DO NOTHING', [accountId]);
  const created = createSubscription(await readState(file), { accountId, now, days: 30 });
  await writeState(file, created.state);
  const slot = deviceCode(await readState(file), created.result.subscriptionId, now);
  await writeState(file, slot.state);
  const activated = await call(app, 'POST', '/v1/activate', { json: { code: slot.code, deviceId, tokens: 'pair' } });
  expect(activated.status).toBe(200);
  return activated.data.accessToken as string;
}

describe('sync access', () => {
  it('defaults to subscribers and lets an admin open it to everyone', () => {
    expect(syncAudience({})).toBe('subscribers');
    expect(maySync({}, false)).toBe(false);
    expect(maySync({}, true)).toBe(true);
    expect(maySync({ syncAudience: 'all' }, false)).toBe(true);
    expect(syncAudience({ syncAudience: 'all' })).toBe('all');
  });

  it('a newer tombstone replaces a row and an older write does not', () => {
    const first = applySync([], [{ id: 'progress:h:1', kind: 'progress', key: 'h:1', body: { time: 10 }, updatedAt: 10, deviceId: 'a', deleted: false }]);
    const older = applySync(first.rows, [{ id: 'progress:h:1', kind: 'progress', key: 'h:1', body: { time: 1 }, updatedAt: 5, deviceId: 'b', deleted: false }]);
    expect(older.changed).toHaveLength(0);
    expect(older.rows[0].body.time).toBe(10);
    const gone = applySync(older.rows, [{ id: 'progress:h:1', kind: 'progress', key: 'h:1', body: {}, updatedAt: 11, deviceId: 'b', deleted: true }]);
    expect(gone.rows[0].deleted).toBe(true);
  });

  it('rejects a huge batch', () => {
    const records = [];
    for (let i = 0; i < 201; i++) records.push({ id: 'p:' + i, kind: 'progress', updatedAt: 1 });
    expect(parseSyncBody({ records }).error).toBe('too_many');
  });
});

describe('POST /v1/sync', () => {
  it('syncs a subscriber, ignores an older write, and stops when the subscription lapses', async () => {
    const file = await testStore();
    const app = createApp(file, async () => ({ status: 200, headers: { get: () => null }, text: async () => '{}' }), {
      env: {},
      monitor: { health: () => null },
    });
    const denied = await call(app, 'POST', '/v1/sync', { json: { since: 0, records: [] } });
    expect(denied.status).toBe(401);

    const tokenA = await tokenFor(app, file, 'acc-sync', DEV_A);
    const headersA = { authorization: 'Bearer ' + tokenA, 'x-device-id': DEV_A };
    const saved = await call(app, 'POST', '/v1/sync', {
      headers: headersA,
      json: {
        since: 0,
        records: [{ id: 'progress:abc:1', kind: 'progress', key: 'abc:1', body: { time: 40 }, updatedAt: 100, deleted: false }],
      },
    });
    expect(saved.status).toBe(200);
    const rows = saved.data.records as { id: string; body: { time: number } }[];
    expect(rows.some((r) => r.id === 'progress:abc:1' && r.body.time === 40)).toBe(true);

    const listed = await call(app, 'GET', '/v1/sync/devices', { headers: headersA });
    expect(listed.status).toBe(200);
    const devices = listed.data.devices as { id: string; self: boolean }[];
    expect(devices.some((d) => d.self && d.id === DEV_A)).toBe(true);

    const tokenB = await tokenFor(app, file, 'acc-sync', DEV_B);
    const pulled = await call(app, 'POST', '/v1/sync', {
      headers: { authorization: 'Bearer ' + tokenB, 'x-device-id': DEV_B },
      json: { since: 0, records: [] },
    });
    expect(pulled.status).toBe(200);
    const both = await call(app, 'GET', '/v1/sync/devices', { headers: headersA });
    const ids = (both.data.devices as { id: string }[]).map((d) => d.id);
    expect(ids).toContain(DEV_A);
    expect(ids).toContain(DEV_B);

    const older = await call(app, 'POST', '/v1/sync', {
      headers: headersA,
      json: {
        since: 0,
        records: [{ id: 'progress:abc:1', kind: 'progress', key: 'abc:1', body: { time: 1 }, updatedAt: 50, deleted: false }],
      },
    });
    const kept = (older.data.records as { body: { time: number } }[]).filter((r) => r.body && r.body.time)[0];
    expect(kept.body.time).toBe(40);

    const other = await call(app, 'POST', '/v1/sync', {
      headers: { authorization: 'Bearer ' + tokenB, 'x-device-id': DEV_B },
      json: { since: 0, records: [] },
    });
    expect(other.status).toBe(200);
    expect((other.data.records as { id: string }[]).some((r) => r.id === 'progress:abc:1')).toBe(true);

    const state = await readState(file);
    state.subscriptions.forEach((s: { paidUntil: number }) => {
      s.paidUntil = 1;
    });
    state.settings = { ...state.settings, syncAudience: 'subscribers' };
    await writeState(file, state);
    const lapsed = await call(app, 'POST', '/v1/sync', { headers: headersA, json: { since: 0, records: [] } });
    expect(lapsed.status).toBe(403);
    expect(lapsed.data.error).toBe('subscribers_only');

    const open = await readState(file);
    open.settings = { ...open.settings, syncAudience: 'all' };
    await writeState(file, open);
    const everyone = await call(app, 'POST', '/v1/sync', { headers: headersA, json: { since: 0, records: [] } });
    expect(everyone.status).toBe(200);
  });

  it('exposes the sync v2 server kill-switch through /v1/me', async () => {
    const file = await testStore();
    const initial = await readState(file);
    initial.accounts.push({ id: 'acc-v2-flag', createdAt: Date.now() });
    await writeState(file, initial);
    const make = (env: Record<string, string>) => createApp(file, async () => ({ status: 200, headers: { get: () => null }, text: async () => '{}' }), {
      env,
      monitor: { health: () => null },
    });
    const app = make({});
    const token = await tokenFor(app, file, 'acc-v2-flag', DEV_A);
    const headers = { authorization: 'Bearer ' + token, 'x-device-id': DEV_A };
    const enabled = await call(app, 'GET', '/v1/me', { headers });
    expect(enabled.status).toBe(200);
    expect(enabled.data.sync.v2).toBe(true);
    const disabled = await call(make({ BILLING_SYNC_V2: '0' }), 'GET', '/v1/me', { headers });
    expect(disabled.status).toBe(200);
    expect(disabled.data.sync.v2).toBe(false);
  });
});

describe('device_sync_seen owner rule', () => {
  it('writes for an existing account and refuses to resurrect a deleted one', async () => {
    const file = await testStore('seenowner');
    const sync = createSyncStore(file.query.bind(file), file.withClient.bind(file));
    await file.query('INSERT INTO accounts (id, ord) VALUES ($1, 1)', ['acc-seen']);
    await sync.seen('acc-seen', DEV_A, 1000);
    expect((await sync.devices('acc-seen')).map((d: { id: string }) => d.id)).toEqual([DEV_A]);
    // this is what POST /v1/account/delete leaves behind: the owner row and every sync row of the account
    await file.query('DELETE FROM device_sync_seen WHERE account_id = $1', ['acc-seen']);
    await file.query('DELETE FROM accounts WHERE id = $1', ['acc-seen']);
    await sync.seen('acc-seen', DEV_A, 2000);
    const rows = await file.query("SELECT count(*)::int AS n FROM device_sync_seen WHERE account_id = 'acc-seen'");
    expect(rows.rows[0].n).toBe(0);
  });
});
