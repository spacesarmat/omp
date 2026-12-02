import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server.mjs';
import { emptyState } from '../src/state.mjs';
import { issueCliAdminLogin, startAdminPanelLogin, confirmAdminPanelLogin } from '../src/logic.mjs';
import { rememberPreview, resetDeskHttp } from '../src/deskHttp.mjs';

function memoryStore() {
  let state = emptyState();
  state.settings.adminReaders = '55';
  return {
    engine: 'memory',
    async read() {
      return state;
    },
    async update(fn: (s: typeof state) => { state?: typeof state; result?: unknown } | typeof state) {
      const out = await fn(state);
      if (out && typeof out === 'object' && 'state' in out && out.state) state = out.state;
      return out && typeof out === 'object' && 'result' in out ? out.result : out;
    },
    registry: {
      async tokenSecret() {
        return 'k'.repeat(40);
      },
      async verifyAccess() {
        return { error: 'bad_token' };
      },
      async activeRowsByCode() {
        return new Map();
      },
      async listDevices() {
        return [];
      },
      async touchRow() {},
      async activeRowForCode() {
        return null;
      },
      async authStats() {
        return { total: 0, refresh: 0, legacy: 0 };
      },
    },
    async info() {
      return { engine: 'memory' };
    },
    async close() {},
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

async function call(app: (req: unknown, res: unknown) => Promise<void>, method: string, path: string, opts: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const payload = opts.body === undefined ? '' : JSON.stringify(opts.body);
  const req = {
    method,
    url: path,
    headers: {
      'x-forwarded-proto': 'https',
      cookie: opts.cookie || '',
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
  await app(req, res);
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(res.body) as Record<string, unknown>;
  } catch {
    data = null;
  }
  return { status: res.status, headers: res.headers, data, body: res.body };
}

describe('broadcast previews', () => {
  it('drops expired drafts and keeps only the newest ones', () => {
    const map = new Map();
    rememberPreview(map, { id: 'old', text: 'one', ids: ['1'], at: 0 }, 0);
    rememberPreview(map, { id: 'fresh', text: 'two', ids: ['1'], at: 11 * 60 * 1000 }, 11 * 60 * 1000);
    expect(map.has('old')).toBe(false);
    expect(map.has('fresh')).toBe(true);
    for (let i = 0; i < 25; i++) {
      rememberPreview(map, { id: 'n' + i, text: 'x', ids: ['1'], at: 11 * 60 * 1000 + i }, 11 * 60 * 1000 + i);
    }
    expect(map.size).toBeLessThanOrEqual(20);
    expect(map.has('fresh')).toBe(false);
    expect(map.has('n24')).toBe(true);
  });
});

describe('desk http', () => {
  it('requires a session, then returns the desk and a live stream', async () => {
    const store = memoryStore();
    const issued = await store.update((s) => issueCliAdminLogin(s, { now: Date.now() }));
    const app = createApp(store, async () => ({ ok: false, status: 0, text: async () => '', json: async () => ({}) }));
    const denied = await call(app, 'GET', '/admin/api/desk');
    expect(denied.status).toBe(401);
    const once = await call(app, 'GET', '/admin/login/once?token=' + encodeURIComponent(String((issued as { token: string }).token)));
    expect(once.status).toBe(302);
    const cookie = String(once.headers['set-cookie'] || '');
    const desk = await call(app, 'GET', '/admin/api/desk', { cookie });
    expect(desk.status).toBe(200);
    expect(desk.data?.role).toBe('full');
    expect(Array.isArray(desk.data?.health)).toBe(true);
    const anon = await call(app, 'POST', '/v1/presence', {
      headers: { 'x-device-id': 'dev-1' },
      body: { diagnostics: '1', events: 'install', version: '1.0.0', platform: 'phone' },
    });
    expect(anon.status).toBe(200);
    const junk = await call(app, 'POST', '/v1/presence', {
      headers: { 'x-device-id': 'dev-1' },
      body: { diagnostics: '1', events: 'login', version: '1.0.0', platform: 'phone' },
    });
    expect(junk.status).toBe(401);
  });

  it('GET /v1/rollout allows a browser preflight for X-Device-Id and no other route does', async () => {
    const app = createApp(memoryStore(), async () => ({ ok: false, status: 0, text: async () => '', json: async () => ({}) }));
    const opt = await call(app, 'OPTIONS', '/v1/rollout');
    expect(opt.status).toBe(204);
    expect(opt.headers['access-control-allow-origin']).toBe('*');
    expect(String(opt.headers['access-control-allow-headers'])).toContain('X-Device-Id');
    expect(opt.headers['access-control-allow-credentials']).toBeUndefined();
    const got = await call(app, 'GET', '/v1/rollout', { headers: { 'x-device-id': 'tv-1' } });
    expect(got.status).toBe(200);
    expect(got.headers['access-control-allow-origin']).toBe('*');
    expect(got.data?.ok).toBe(true);
    expect(typeof got.data?.beta).toBe('boolean');
    const missing = await call(app, 'GET', '/v1/rollout');
    expect(missing.status).toBe(400);
    expect(missing.headers['access-control-allow-origin']).toBe('*');
    const closed = await call(app, 'OPTIONS', '/v1/search');
    expect(closed.status).toBe(204);
    expect(closed.headers['access-control-allow-origin']).toBeUndefined();
    const crashOpt = await call(app, 'OPTIONS', '/v1/crash');
    expect(crashOpt.status).toBe(204);
    expect(crashOpt.headers['access-control-allow-origin']).toBe('*');
    expect(String(crashOpt.headers['access-control-allow-headers'])).toContain('X-Device-Id');
    expect(String(crashOpt.headers['access-control-allow-headers'])).toContain('Content-Type');
    expect(crashOpt.headers['access-control-allow-credentials']).toBeUndefined();
    const posted = await call(app, 'POST', '/v1/crash', {
      headers: { 'x-device-id': 'tv-1' },
      body: { diagnostics: '1', payload: JSON.stringify({ message: 'boom', stack: 'at a', version: '1', platform: 'webos' }) },
    });
    expect(posted.status).toBe(200);
    expect(posted.headers['access-control-allow-origin']).toBe('*');
  });

  it('stores a crash with no account and still caps one IP when the device id changes', async () => {
    resetDeskHttp();
    const store = memoryStore();
    const app = createApp(store, async () => ({ ok: false, status: 0, text: async () => '', json: async () => ({}) }));
    const body = {
      diagnostics: '1',
      payload: JSON.stringify({ message: 'boom', stack: 'at a\nat b', version: '1.2.3', platform: 'phone' }),
    };
    const bad = await call(app, 'POST', '/v1/crash', { headers: { 'x-device-id': 'dev-1', authorization: 'Bearer nope' }, body });
    expect(bad.status).toBe(401);
    for (let i = 1; i <= 5; i++) {
      const next = await call(app, 'POST', '/v1/crash', { headers: { 'x-device-id': 'dev-' + i }, body });
      expect(next.status).toBe(200);
      expect(next.data?.stored).toBe(true);
    }
    const saved = await store.read();
    expect(saved.crashGroups).toHaveLength(1);
    const blocked = await call(app, 'POST', '/v1/crash', { headers: { 'x-device-id': 'dev-99' }, body });
    expect(blocked.status).toBe(429);
  });

  it('serves the trend fields, the samples of one group and a log that never comes back empty', async () => {
    resetDeskHttp();
    const store = memoryStore();
    const now = Date.now();
    const issued = await store.update((s) => issueCliAdminLogin(s, { now }));
    const app = createApp(store, async () => ({ ok: false, status: 0, text: async () => '', json: async () => ({}) }));
    const once = await call(app, 'GET', '/admin/login/once?token=' + encodeURIComponent(String((issued as { token: string }).token)));
    const cookie = String(once.headers['set-cookie'] || '');
    const send = (deviceId: string, payload: unknown) =>
      call(app, 'POST', '/v1/crash', { headers: { 'x-device-id': deviceId }, body: { diagnostics: '1', payload: JSON.stringify(payload) } });
    expect((await send('dev-1', { message: 'boom', stack: 'at a\n', version: '1.2.0', platform: 'phone', kind: 'window' })).data?.stored).toBe(true);
    await send('dev-2', { message: 'boom', stack: 'at a\n', version: '1.3.0', platform: 'tv', kind: 'manual', comment: 'упало при старте' });
    await send('dev-3', { message: 'другое', stack: 'at b\n', version: '1.2.0', platform: 'webos' });

    const list = await call(app, 'GET', '/admin/api/crashes', { cookie });
    const groups = list.data?.groups as { id: string; title: string; devices: number; platforms: { p: string; n: number }[]; hourly: unknown[]; kind: string; firstAt: number; lastAt: number }[];
    expect(groups).toHaveLength(2);
    const times = groups.map((g) => g.lastAt);
    expect(times.every((v, i) => i === 0 || times[i - 1] >= v)).toBe(true);
    const boom = groups.find((g) => g.title === 'boom')!;
    expect(boom.devices).toBe(2);
    expect(boom.platforms).toEqual([{ p: 'phone', n: 1 }, { p: 'tv', n: 1 }]);
    expect(boom.hourly).toHaveLength(1);
    expect(boom.kind).toBe('manual');
    expect(boom.firstAt).toBeGreaterThan(0);

    const reports = await call(app, 'GET', '/admin/api/crashes/reports?id=' + boom.id, { cookie });
    const occurrences = reports.data?.occurrences as { id: string; full: boolean }[];
    expect(occurrences).toHaveLength(2);
    expect(occurrences[0].full).toBe(true);
    expect(reports.data?.comment).toBe('упало при старте');
    expect(String(reports.data?.draft)).toContain('Платформы: phone x1, tv x1');

    const picked = await call(app, 'GET', '/admin/api/crashes/log?id=' + boom.id + '&reportId=' + occurrences[0].id, { cookie });
    expect(picked.status).toBe(200);
    expect(picked.body).toContain('at a');
    expect(picked.headers['cache-control']).toBe('no-store');
    // A report id nobody knows about must still give the stack the group kept, not an empty window.
    const stale = await call(app, 'GET', '/admin/api/crashes/log?id=' + boom.id + '&reportId=gone', { cookie });
    expect(stale.body).toContain('at a');
    // And it must say the stack belongs to the group, not to the case that was picked.
    expect(stale.body).toContain('сохранённый стек группы');

    // An hour older than the day window drops out when reading, not only at the next crash of that group.
    const HOUR = 60 * 60 * 1000;
    const nowMs = Date.now();
    await store.update((s) => {
      const groups = (s as unknown as { crashGroups: { id: string; hourly: { t: number; v: number }[] }[] }).crashGroups;
      const target = groups.find((g) => g.id === boom.id);
      if (target) target.hourly = [{ t: nowMs - 40 * HOUR, v: 7 }, { t: nowMs, v: 1 }];
      return { state: s };
    });
    const again = await call(app, 'GET', '/admin/api/crashes', { cookie });
    const after = (again.data?.groups as { id: string; hourly: unknown[] }[]).find((g) => g.id === boom.id);
    expect(after?.hourly).toHaveLength(1);

    // A registry that answered nothing is not the same as nobody having linked a device.
    (store.registry as { activeRowsByCode: () => Promise<unknown> }).activeRowsByCode = async () => {
      throw new Error('registry down');
    };
    const broken = await call(app, 'GET', '/admin/api/crashes/users?id=' + boom.id, { cookie });
    expect(broken.data?.available).toBe(false);
    expect(broken.data?.ok).toBe(false);
    expect(String(broken.data?.error)).toContain('Реестр');
    expect(broken.data?.users).toEqual([]);
    (store.registry as { activeRowsByCode: () => Promise<unknown> }).activeRowsByCode = async () => new Map();

    const users = await call(app, 'GET', '/admin/api/crashes/users?id=' + boom.id, { cookie });
    expect(users.data?.ok).toBe(true);
    expect(users.data?.users).toEqual([]);
    const missing = await call(app, 'GET', '/admin/api/crashes/reports?id=nope', { cookie });
    expect(missing.data?.ok).toBe(false);
    const anon = await call(app, 'GET', '/admin/api/crashes/reports?id=' + boom.id);
    expect(anon.status).toBe(401);
  });

  it('serves a crash screenshot as an image and never as anything else', async () => {
    resetDeskHttp();
    const store = memoryStore();
    const issued = await store.update((s) => issueCliAdminLogin(s, { now: Date.now() }));
    const app = createApp(store, async () => ({ ok: false, status: 0, text: async () => '', json: async () => ({}) }));
    const once = await call(app, 'GET', '/admin/login/once?token=' + encodeURIComponent(String((issued as { token: string }).token)));
    const cookie = String(once.headers['set-cookie'] || '');
    const png =
      'data:image/png;base64,' +
      Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from([0, 0, 0, 13]),
        Buffer.from('IHDR'),
        Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]),
        Buffer.alloc(4),
        Buffer.from([0, 0, 0, 2]),
        Buffer.from('IDAT'),
        Buffer.from([1, 2]),
        Buffer.alloc(4),
        Buffer.from([0, 0, 0, 0]),
        Buffer.from('IEND'),
        Buffer.alloc(4),
      ]).toString('base64');
    await call(app, 'POST', '/v1/crash', {
      headers: { 'x-device-id': 'dev-shot' },
      body: { diagnostics: '1', payload: JSON.stringify({ message: 'shot crash', stack: 'at a\n', version: '1.2.0', platform: 'phone', screenshot: png }) },
    });
    const list = await call(app, 'GET', '/admin/api/crashes', { cookie });
    const group = (list.data?.groups as { id: string; title: string }[]).find((g) => g.title === 'shot crash')!;
    const reports = await call(app, 'GET', '/admin/api/crashes/reports?id=' + group.id, { cookie });
    const occ = (reports.data?.occurrences as { id: string; shot: boolean }[])[0];
    expect(occ.shot).toBe(true);

    const img = await call(app, 'GET', '/admin/api/crashes/shot?id=' + group.id + '&reportId=' + occ.id, { cookie });
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toBe('no-store');
    // The magic-byte check lives in the crashShotBytes unit test: this mock res stores chunks as text,
    // so it cannot assert binary fidelity.
    expect(String(img.body).length).toBeGreaterThan(0);

    // A group without a picture answers 404 instead of an empty image or an HTML page.
    const miss = await call(app, 'GET', '/admin/api/crashes/shot?id=' + group.id + '&reportId=absent', { cookie });
    expect(miss.status).toBe(404);
    const anon = await call(app, 'GET', '/admin/api/crashes/shot?id=' + group.id + '&reportId=' + occ.id);
    expect(anon.status).toBe(401);

    // A reader account on a normal deployment may read the crash text but must not download screen
    // pixels. ctx.readOnly is a deployment flag, so the role behind the session is what is checked.
    const started = await store.update((s) => startAdminPanelLogin(s, { now: Date.now() }));
    const token = (started as { token: string }).token;
    await store.update((s) => confirmAdminPanelLogin(s, { token, telegramId: '55', now: Date.now() }));
    const panel = await call(app, 'GET', '/admin/login/telegram/status?token=' + encodeURIComponent(token));
    const readerCookie = String(panel.headers['set-cookie'] || '').split(';')[0];
    expect(readerCookie).toContain('omp_admin=');
    const readerShot = await call(app, 'GET', '/admin/api/crashes/shot?id=' + group.id + '&reportId=' + occ.id, { cookie: readerCookie });
    expect(readerShot.status).toBe(403);
    const readerLog = await call(app, 'GET', '/admin/api/crashes/log?id=' + group.id, { cookie: readerCookie });
    expect(readerLog.status).toBe(200);

    // The deployment-wide read-only mode keeps blocking the route as well.
    const roIssued = await store.update((s) => issueCliAdminLogin(s, { now: Date.now() }));
    const roApp = createApp(store, async () => ({ ok: false, status: 0, text: async () => '', json: async () => ({}) }), { readOnly: true });
    const roOnce = await call(roApp, 'GET', '/admin/login/once?token=' + encodeURIComponent(String((roIssued as { token: string }).token)));
    const roShot = await call(roApp, 'GET', '/admin/api/crashes/shot?id=' + group.id + '&reportId=' + occ.id, { cookie: String(roOnce.headers['set-cookie'] || '') });
    expect(roShot.status).toBe(403);
  });

  it('records the signed-in admin on a credit', async () => {
    const store = memoryStore();
    const now = Date.now();
    await store.update((s) => {
      s.accounts = [{ id: 'a1' }];
      s.subscriptions = [{ id: 's1', accountId: 'a1', product: 'jackett', paidUntil: now + 86400000, creditRub: 0 }];
      return { state: s };
    });
    const issued = await store.update((s) => issueCliAdminLogin(s, { now }));
    const app = createApp(store, async () => ({ ok: false, status: 0, text: async () => '', json: async () => ({}) }));
    const once = await call(app, 'GET', '/admin/login/once?token=' + encodeURIComponent(String((issued as { token: string }).token)));
    const cookie = String(once.headers['set-cookie'] || '');
    const desk = await call(app, 'GET', '/admin/api/desk', { cookie });
    const saved = await call(app, 'POST', '/admin/api/credit', {
      cookie,
      body: { csrf: desk.data?.csrf, accountId: 'a1', rub: 15, confirm: 'yes' },
    });
    expect(saved.status).toBe(200);
    expect(saved.data?.creditRub).toBe(15);
    const state = await store.read();
    const row = (state.audit || []).find((a: { action?: string }) => a.action === 'credit');
    expect(row && row.actor).toEqual({ kind: 'admin', id: 'cli', label: 'cli' });
  });
});
