import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/server.mjs';
import { emptyState } from '../src/state.mjs';
import { resetDeskHttp } from '../src/deskHttp.mjs';

const H = 'a'.repeat(40);
const far = Date.now() + 30 * 24 * 60 * 60 * 1000;

/** A store with one linked account, its paid subscription and one bound device. */
function memoryStore() {
  let state = emptyState();
  state.accounts = [{ id: 'a1', telegramId: '55', lang: 'ru' }];
  state.subscriptions = [{ id: 'sub1', accountId: 'a1', paidUntil: far }];
  state.codes = [{ id: 'c1', deviceId: 'dev-1', subscriptionId: 'sub1', revoked: false }];
  return {
    engine: 'memory',
    async read() {
      return state;
    },
    async update(fn: (s: typeof state) => { state?: typeof state } | typeof state) {
      const out = await fn(state);
      if (out && typeof out === 'object' && 'state' in out && out.state) state = out.state;
      return out && typeof out === 'object' && 'result' in out ? out.result : out;
    },
    registry: {
      async tokenSecret() {
        return 'k'.repeat(40);
      },
      async verifyAccess() {
        return { row: { id: 'r1', code_id: 'c1' } };
      },
      async activeRowsByCode() {
        return new Map([['c1', [{ device_id: 'dev-1' }]]]);
      },
      async listDevices() {
        return [];
      },
      async touchRow() {},
      async activeRowForCode() {
        return { id: 'r1', device_id: 'dev-1' };
      },
      async authStats() {
        return { total: 0, refresh: 0, legacy: 0 };
      },
    },
    async info() {
      return { engine: 'memory' };
    },
    async close() {},
    peek: () => state,
  };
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
    write(buf?: Buffer | string) {
      this.body += Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf || '');
      return true;
    },
    on() {
      return this;
    },
    flushHeaders() {},
  };
}

async function call(app: unknown, method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}) {
  const payload = opts.body === undefined ? '' : JSON.stringify(opts.body);
  const req = {
    method,
    url: path,
    headers: {
      'x-forwarded-proto': 'https',
      cookie: '',
      accept: 'application/json',
      'content-type': opts.body === undefined ? '' : 'application/json',
      ...(opts.headers || {}),
    },
    async *[Symbol.asyncIterator]() {
      if (payload) yield Buffer.from(payload);
    },
    on() {},
  };
  const res = mockRes();
  await (app as (r: unknown, s: unknown) => Promise<void>)(req, res);
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(res.body) as Record<string, unknown>;
  } catch {
    data = null;
  }
  return { status: res.status, headers: res.headers, data };
}

const net = async () => ({ ok: false, status: 0, text: async () => '', json: async () => ({}) });
const TOKEN = { authorization: 'Bearer a1.payload.sig' };
const good = { subscriptionId: 's1', notifyTelegram: true, query: 'тест', items: [{ infohash: H, title: 'Раздача 1080p', size: 5_000_000_000, at: Date.now() }] };

beforeEach(() => resetDeskHttp());

describe('POST /v1/subs/findings', () => {
  it('accepts a report from a bound device and queues it for the account', async () => {
    const store = memoryStore();
    const res = await call(createApp(store, net), 'POST', '/v1/subs/findings', {
      headers: { 'x-device-id': 'dev-1', ...TOKEN },
      body: good,
    });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ ok: true, stored: 1 });
    const b = store.peek().subsFindings.a1;
    expect(b.rows.length).toBe(1);
    expect(b.rows[0].title).toBe('Раздача 1080p');
    expect(b.rows[0].subId).toBe('s1');
  });
  it('counts a repeated find as nothing new', async () => {
    const app = createApp(memoryStore(), net);
    const first = await call(app, 'POST', '/v1/subs/findings', { headers: { 'x-device-id': 'dev-1', ...TOKEN }, body: good });
    const second = await call(app, 'POST', '/v1/subs/findings', { headers: { 'x-device-id': 'dev-1', ...TOKEN }, body: good });
    expect(first.data).toMatchObject({ stored: 1 });
    expect(second.data).toMatchObject({ stored: 0 });
  });
  it('refuses an anonymous or unknown-token report: no account, no notice', async () => {
    const app = createApp(memoryStore(), net);
    const anon = await call(app, 'POST', '/v1/subs/findings', { headers: { 'x-device-id': 'dev-1' }, body: good });
    expect(anon.status).toBe(401);
    expect(anon.data).toMatchObject({ error: 'token_required' });
    const badStore = memoryStore();
    badStore.registry.verifyAccess = async () => ({ error: 'bad_token' });
    const bad = await call(createApp(badStore, net), 'POST', '/v1/subs/findings', { headers: { 'x-device-id': 'dev-1', ...TOKEN }, body: good });
    expect(bad.status).toBe(401);
    expect(bad.data).toMatchObject({ error: 'bad_token' });
  });
  it('rejects a report without a real infohash', async () => {
    const store = memoryStore();
    const res = await call(createApp(store, net), 'POST', '/v1/subs/findings', {
      headers: { 'x-device-id': 'dev-1', ...TOKEN },
      body: { subscriptionId: 's1', items: [{ infohash: 'nope', title: 'X' }] },
    });
    expect(res.status).toBe(400);
    expect(res.data).toMatchObject({ error: 'no_items' });
    expect(store.peek().subsFindings === undefined).toBe(true);
  });
  it('answers OPTIONS with the device headers allowed', async () => {
    const res = await call(createApp(memoryStore(), net), 'OPTIONS', '/v1/subs/findings');
    expect(res.headers['access-control-allow-methods']).toContain('POST');
    expect(res.headers['access-control-allow-headers']).toContain('Authorization');
  });
  it('rate-limits one device before anything more is stored', async () => {
    const store = memoryStore();
    const app = createApp(store, net);
    let last = { status: 0, data: null as Record<string, unknown> | null };
    for (let i = 0; i < 70; i++) {
      last = await call(app, 'POST', '/v1/subs/findings', {
        headers: { 'x-device-id': 'dev-1', ...TOKEN },
        body: { subscriptionId: 's1', items: [{ infohash: i.toString(16).padStart(40, '0'), title: 't' + i }] },
      });
      if (last.status === 429) break;
    }
    expect(last.status).toBe(429);
    expect(store.peek().subsFindings.a1.rows.length).toBeLessThan(70);
  });
});
