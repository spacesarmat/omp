/** Admin desk routes and POST /v1/presence. Returns true when the request was answered. */
import { publishAdmin, resetAdminLive, sseHeartbeat, SSE_HEADERS, subscribeAdmin } from './adminLive.mjs';
import {
  addCredit,
  applyRollback,
  buildHealth,
  confirmed,
  containerName,
  cpuPercent,
  dailyWindow,
  deviceKey,
  deviceTable,
  diskRatio,
  errorCount,
  findRollback,
  funnelView,
  hourlyPayments,
  ingestPresence,
  memBytes,
  onlineCount,
  parsePresence,
  rankingView,
  recordProbes,
  redactText,
  restartAllowed,
  revenueView,
  roleOf,
  searchDesk,
  setWatchFlag,
  sourceStats,
  usersFrom,
} from './desk.mjs';
import { dailySeries, linkedAccount, logAudit, redeemPromo, redeemReferralCode } from './logic.mjs';
import { DELETE_CODE_TTL_MS, accountCrashOwners, issueDeleteCode, purgeAccount, verifyDeleteCode } from './accountPurge.mjs';
import { purgeAccountSql } from './db/pg/purgeSql.mjs';
import { copyRecipient } from './bot.mjs';
import { countNew, parseReport, recordFindings } from './subsFindings.mjs';
import { betaCohort, broadcastAudience, crashAffectedUsers, crashDetail, crashDraft, crashLogText, crashReport, crashShotBytes, freshHourly, ingestCrash, setCrashStatus, versionSummary } from './crashIn.mjs';
import { monitorEnv } from './monitorChecks.mjs';
import { probeAllServices } from './services.mjs';

const hits = new Map();
let probeCache = { at: 0, value: null };

/** Public browser calls from webOS (file:// XHR). Each path names the methods and headers it needs. */
const BROWSER_ROUTES = {
  '/v1/rollout': { methods: 'GET, OPTIONS', headers: 'X-Device-Id' },
  '/v1/crash': { methods: 'POST, OPTIONS', headers: 'X-Device-Id, Content-Type, Authorization' },
  '/v1/subs/findings': { methods: 'POST, OPTIONS', headers: 'X-Device-Id, Content-Type, Authorization' },
  '/v2/sync/presence': { methods: 'GET, POST, OPTIONS', headers: 'X-Device-Id, Content-Type, Authorization' },
  '/v1/account/delete': { methods: 'POST, OPTIONS', headers: 'X-Device-Id, Content-Type, Authorization' },
  '/v1/account/code': { methods: 'POST, OPTIONS', headers: 'X-Device-Id, Content-Type, Authorization' },
};

export function isBrowserRead(path) {
  return Object.prototype.hasOwnProperty.call(BROWSER_ROUTES, path);
}

/** Any origin, no credentials. Other routes stay closed. */
export function browserReadCors(path, extra) {
  const row = BROWSER_ROUTES[path];
  if (!row) return extra || {};
  return Object.assign(
    {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': row.methods,
      'access-control-allow-headers': row.headers,
    },
    extra || {},
  );
}

export function resetDeskHttp() {
  hits.clear();
  probeCache = { at: 0, value: null };
  resetAdminLive();
}

function allowRate(key, now, limit, windowMs) {
  const prev = hits.get(key) || [];
  const arr = prev.filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    hits.set(key, arr);
    return false;
  }
  arr.push(now);
  hits.set(key, arr);
  return true;
}

async function cachedProbes(settings, net) {
  const now = Date.now();
  if (probeCache.value && now - probeCache.at < 30000) return probeCache.value;
  const value = await probeAllServices(settings, net);
  probeCache = { at: now, value };
  return value;
}

function want(path) {
  return (
    path === '/admin/api/events' ||
    path === '/admin/api/desk' ||
    path === '/admin/api/search' ||
    path === '/admin/api/nuc' ||
    path === '/admin/api/nuc/logs' ||
    path === '/admin/api/nuc/restart' ||
    path === '/admin/api/sources/check' ||
    path === '/admin/api/sources/toggle' ||
    path === '/admin/api/credit' ||
    path === '/admin/api/rollback' ||
    path === '/admin/api/rank/pin' ||
    path === '/admin/api/crashes' ||
    path === '/admin/api/crashes/status' ||
    path === '/admin/api/crashes/log' ||
    path === '/admin/api/crashes/draft' ||
    path === '/admin/api/crashes/reports' ||
    path === '/admin/api/crashes/users' ||
    path === '/admin/api/crashes/shot' ||
    path === '/admin/api/broadcast/preview' ||
    path === '/admin/api/broadcast/send' ||
    path === '/admin/api/logins' ||
    path === '/v1/presence' ||
    path === '/v1/crash' ||
    path === '/v1/subs/findings' ||
    path === '/v1/account/delete' ||
    path === '/v1/account/code' ||
    path === '/v1/promo' ||
    path === '/v1/rollout'
  );
}

export async function handleDesk(ctx) {
  const path = ctx.path;
  if (!want(path)) return false;
  const { req, res } = ctx;
  if (path === '/admin/api/events' && req.method === 'GET') return openEvents(ctx);
  if (path === '/v1/presence' && req.method === 'POST') return presence(ctx);
  if (path === '/v1/crash' && req.method === 'POST') return crashPost(ctx);
  if (path === '/v1/subs/findings' && req.method === 'POST') return subsFindingsPost(ctx);
  if (path === '/v1/account/delete' && req.method === 'POST') return accountDeletePost(ctx);
  if (path === '/v1/account/code' && req.method === 'POST') return accountCodePost(ctx);
  if (path === '/v1/promo' && req.method === 'POST') return promoPost(ctx);
  if (path === '/v1/rollout' && req.method === 'GET') return rollout(ctx);
  const admin = ctx.adminOf(req);
  if (!admin) {
    ctx.json(res, 401, { auth: false });
    return true;
  }
  if (req.method === 'GET' && path === '/admin/api/desk') return sendDesk(ctx, admin);
  if (req.method === 'GET' && path === '/admin/api/search') return sendSearch(ctx);
  if (req.method === 'GET' && path === '/admin/api/nuc') return sendNuc(ctx);
  if (req.method === 'GET' && path === '/admin/api/nuc/logs') return sendLogs(ctx);
  if (req.method === 'GET' && path === '/admin/api/crashes') return sendCrashes(ctx);
  if (req.method === 'GET' && path === '/admin/api/crashes/log') return sendCrashLog(ctx);
  if (req.method === 'GET' && path === '/admin/api/crashes/draft') return sendCrashDraft(ctx);
  if (req.method === 'GET' && path === '/admin/api/crashes/reports') return sendCrashReports(ctx);
  if (req.method === 'GET' && path === '/admin/api/crashes/users') return sendCrashUsers(ctx);
  if (req.method === 'GET' && path === '/admin/api/crashes/shot') return sendCrashShot(ctx);
  if (req.method === 'GET' && path === '/admin/api/logins') return sendLogins(ctx);
  if (req.method !== 'POST') {
    ctx.json(res, 405, { ok: false, error: 'method' });
    return true;
  }
  const body = await ctx.readBody(req);
  if (body.csrf !== admin.csrf) {
    ctx.json(res, 403, { ok: false, error: 'forbidden' });
    return true;
  }
  const state = await ctx.store.read();
  const role = roleOf(state.settings, admin);
  if (role !== 'full') {
    ctx.json(res, 403, { ok: false, error: 'Режим только просмотра' });
    return true;
  }
  if (ctx.readOnly) {
    ctx.json(res, 503, { ok: false, error: 'read_only' });
    return true;
  }
  if (path === '/admin/api/sources/check') return checkSources(ctx, admin, state);
  if (path === '/admin/api/sources/toggle') return toggleSource(ctx, admin, body);
  if (path === '/admin/api/credit') return credit(ctx, admin, body);
  if (path === '/admin/api/rollback') return rollback(ctx, admin, body);
  if (path === '/admin/api/rank/pin') return pinRank(ctx, admin, body);
  if (path === '/admin/api/nuc/restart') return restartContainer(ctx, admin, body);
  if (path === '/admin/api/crashes/status') return crashStatus(ctx, admin, body);
  if (path === '/admin/api/broadcast/preview') return broadcastPreview(ctx, body);
  if (path === '/admin/api/broadcast/send') return broadcastSend(ctx, admin, body);
  ctx.json(res, 404, { ok: false, error: 'not_found' });
  return true;
}

function openEvents(ctx) {
  const admin = ctx.adminOf(ctx.req);
  if (!admin) {
    ctx.json(ctx.res, 401, { auth: false });
    return true;
  }
  const res = ctx.res;
  res.writeHead(200, SSE_HEADERS);
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  res.write(sseHeartbeat());
  const drop = subscribeAdmin((chunk) => {
    try {
      res.write(chunk);
    } catch {
      /* closed */
    }
  });
  const timer = setInterval(() => {
    try {
      res.write(sseHeartbeat());
    } catch {
      /* closed */
    }
  }, 15000);
  const stop = () => {
    clearInterval(timer);
    drop();
  };
  ctx.req.on('close', stop);
  res.on('close', stop);
  return true;
}

async function sendDesk(ctx, admin) {
  const state = await ctx.store.read();
  const now = Date.now();
  let probes = null;
  try {
    probes = await cachedProbes(state.settings, ctx.net);
  } catch {
    probes = null;
  }
  let registry = null;
  if (ctx.store.registry && typeof ctx.store.registry.activeRowsByCode === 'function') {
    try {
      registry = await ctx.store.registry.activeRowsByCode();
    } catch {
      registry = null;
    }
  }
  const devices = deviceTable(state, registry, state.deskVersions, now);
  const series = dailySeries(state, now, 30);
  const hours = hourlyPayments(state, now);
  const disk = await diskRatio(monitorEnv(ctx.env).diskPaths);
  ctx.json(ctx.res, 200, {
    ok: true,
    role: roleOf(state.settings, admin),
    csrf: admin.csrf,
    asOf: now,
    health: buildHealth(probes, state.deskSources),
    online: onlineCount(devices),
    devices,
    users: usersFrom(state, now),
    errors: errorCount(state, now),
    spark24: hours.map((r) => ({ t: r.t, v: Math.round(r.v), n: r.n })),
    spark7: dailyWindow(series, 7).map((r) => ({ t: r.t, v: Math.round(r.v) })),
    sources: sourceBlock(state, probes),
    ranking: rankingView(state),
    cache: {
      enabled: !!(state.settings && state.settings.cacheNodesEnabled),
      note: 'Узлы, диск и закрепления на экране Кэш',
    },
    funnel: funnelView(state, now),
    revenue: revenueView(state, series, now),
    disk: disk ? { path: disk.path, free: disk.free, total: disk.total, ratio: Math.round(disk.ratio * 1000) / 10 } : null,
    rollbacks: (state.deskRollbacks || []).slice(-20).reverse().map((r) => ({ id: r.id, at: r.at })),
    versions: versionSummary(state.deskVersions),
    betaPercent: betaPercentOf(state.settings),
  });
  return true;
}

function betaPercentOf(settings) {
  const raw = settings && settings.betaPercent;
  if (raw === undefined || raw === null || raw === '') return 100;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 100;
  return Math.max(0, Math.min(100, Math.floor(n)));
}

function sourceBlock(state, probes) {
  const keys = ['jackett', 'jacred', 'bitmagnet', 'torrserver'];
  return keys.map((key) => {
    const probe = probes && probes[key];
    const stat = sourceStats(state.deskSources && state.deskSources[key], probe);
    return {
      name: key,
      ...stat,
      enabled: probe ? probe.enabled !== false && (key !== 'bitmagnet' || probe.enabled === true) : key !== 'bitmagnet',
      configured: probe ? !!probe.configured : false,
      url: probe && probe.url ? probe.url : '',
    };
  });
}

async function sendSearch(ctx) {
  const state = await ctx.store.read();
  const now = Date.now();
  let registry = null;
  if (ctx.store.registry && typeof ctx.store.registry.activeRowsByCode === 'function') {
    try {
      registry = await ctx.store.registry.activeRowsByCode();
    } catch {
      registry = null;
    }
  }
  const devices = deviceTable(state, registry, state.deskVersions, now);
  const q = ctx.url.searchParams.get('q') || '';
  ctx.json(ctx.res, 200, { ok: true, hits: searchDesk(state, devices, q) });
  return true;
}

async function sendNuc(ctx) {
  const env = monitorEnv(ctx.env);
  const disk = await diskRatio(env.diskPaths);
  const docker = await readDocker(env, ctx.net);
  ctx.json(ctx.res, 200, {
    ok: true,
    disk: disk ? { path: disk.path, free: disk.free, total: disk.total, ratio: Math.round(disk.ratio * 1000) / 10 } : null,
    ...docker,
    restart: !!String((ctx.env && ctx.env.BILLING_DOCKER_RESTART_URL) || '').trim(),
    allow: ['omp-jackett', 'omp-jacred', 'omp-torrserver', 'omp-flaresolverr', 'omp-bitmagnet'],
  });
  return true;
}

async function readDocker(env, net) {
  if (!env.dockerProxy) return { configured: false, host: null, containers: [], error: 'нет BILLING_DOCKER_PROXY_URL' };
  try {
    const filters = encodeURIComponent(JSON.stringify({ label: ['com.docker.compose.project=' + env.composeProject] }));
    const list = await dockerJson(net, env.dockerProxy + '/containers/json?all=1&filters=' + filters);
    let host = null;
    try {
      const info = await dockerJson(net, env.dockerProxy + '/info');
      host = { cpus: Number(info.NCPU) || 0, mem: Number(info.MemTotal) || 0 };
    } catch {
      host = null;
    }
    const containers = [];
    const rows = Array.isArray(list) ? list.slice(0, 40) : [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const name = containerName(row);
      let cpu = null;
      let mem = null;
      try {
        const stats = await dockerJson(net, env.dockerProxy + '/containers/' + row.Id + '/stats?stream=false&one-shot=true');
        cpu = cpuPercent(stats);
        mem = memBytes(stats);
      } catch {
        /* stats are optional */
      }
      containers.push({
        id: String(row.Id || '').slice(0, 12),
        name,
        state: row.State || '',
        status: row.Status || '',
        cpu,
        mem,
        restart: restartAllowed(name),
      });
    }
    return { configured: true, host, containers, error: '' };
  } catch (e) {
    return { configured: true, host: null, containers: [], error: 'docker' };
  }
}

async function dockerJson(net, url) {
  const res = await net(url, { headers: { accept: 'application/json' } });
  const text = typeof res.text === 'function' ? await res.text() : '';
  if (!res.ok && res.status !== 200) throw new Error('http');
  return JSON.parse(text || 'null');
}

async function sendLogs(ctx) {
  const name = String(ctx.url.searchParams.get('name') || '');
  if (!restartAllowed(name)) {
    ctx.json(ctx.res, 400, { ok: false, error: 'Этот контейнер нельзя читать из панели' });
    return true;
  }
  const env = monitorEnv(ctx.env);
  if (!env.dockerProxy) {
    ctx.json(ctx.res, 200, { ok: false, error: 'нет BILLING_DOCKER_PROXY_URL', lines: '' });
    return true;
  }
  try {
    const res = await ctx.net(env.dockerProxy + '/containers/' + encodeURIComponent(name) + '/logs?stdout=1&stderr=1&tail=40', {});
    const text = typeof res.text === 'function' ? await res.text() : '';
    ctx.json(ctx.res, 200, { ok: !!res.ok, lines: redactText(text) });
  } catch {
    ctx.json(ctx.res, 200, { ok: false, error: 'логи недоступны', lines: '' });
  }
  return true;
}

async function restartContainer(ctx, admin, body) {
  if (!confirmed(body)) {
    ctx.json(ctx.res, 409, { ok: false, error: 'Нужно подтверждение', needConfirm: true });
    return true;
  }
  const name = String(body.name || '').replace(/^\//, '');
  if (!restartAllowed(name)) {
    ctx.json(ctx.res, 400, { ok: false, error: 'Перезапуск этого контейнера запрещён' });
    return true;
  }
  const base = String((ctx.env && ctx.env.BILLING_DOCKER_RESTART_URL) || '').trim().replace(/\/+$/, '');
  if (!base) {
    ctx.json(ctx.res, 200, { ok: false, error: 'Перезапуск не настроен (BILLING_DOCKER_RESTART_URL)' });
    return true;
  }
  try {
    const res = await ctx.net(base + '/restart?name=' + encodeURIComponent(name), { method: 'POST' });
    const ok = !!(res && (res.ok || res.status === 204 || res.status === 200));
    await ctx.audit('nuc_restart', name + (ok ? ' ok' : ' fail'), admin);
    publishAdmin({ type: 'nuc', name });
    ctx.json(ctx.res, 200, { ok, error: ok ? '' : 'docker отказал' });
  } catch {
    ctx.json(ctx.res, 200, { ok: false, error: 'docker недоступен' });
  }
  return true;
}

async function checkSources(ctx, admin, state) {
  const probes = await probeAllServices(state.settings, ctx.net);
  probeCache = { at: Date.now(), value: probes };
  await ctx.store.update((cur) => ({ state: recordProbes(cur, probes, Date.now()) }));
  await ctx.audit('sources_check', 'ok', admin);
  publishAdmin({ type: 'source' });
  ctx.json(ctx.res, 200, { ok: true, health: buildHealth(probes, (await ctx.store.read()).deskSources) });
  return true;
}

async function toggleSource(ctx, admin, body) {
  const key = String(body.source || '');
  const map = { jackett: 'jackettEnabled', jacred: 'jacredEnabled', bitmagnet: 'bitmagnetEnabled' };
  const field = map[key];
  if (!field) {
    ctx.json(ctx.res, 400, { ok: false, error: 'Неизвестный источник' });
    return true;
  }
  const enabled = body.enabled === true || body.enabled === 'true' || body.enabled === '1';
  if (!enabled && !confirmed(body)) {
    ctx.json(ctx.res, 409, { ok: false, error: 'Выключение нужно подтвердить', needConfirm: true });
    return true;
  }
  await ctx.store.update((cur) => ({
    state: { ...cur, settings: { ...cur.settings, [field]: enabled } },
  }));
  probeCache = { at: 0, value: null };
  await ctx.audit('source_toggle', key + ' ' + (enabled ? 'on' : 'off'), admin);
  publishAdmin({ type: 'source', name: key });
  ctx.json(ctx.res, 200, { ok: true, source: key, enabled });
  return true;
}

function creditActor(admin) {
  if (admin && admin.via === 'cli') return { kind: 'admin', id: 'cli', label: 'cli' };
  const id = admin && admin.telegramId ? String(admin.telegramId) : '';
  if (id) return { kind: 'admin', id, label: id };
  return { kind: 'admin', id: '', label: 'панель' };
}

async function credit(ctx, admin, body) {
  if (!confirmed(body)) {
    ctx.json(ctx.res, 409, { ok: false, error: 'Нужно подтверждение', needConfirm: true });
    return true;
  }
  const out = await ctx.store.update((cur) => addCredit(cur, { accountId: body.accountId, rub: body.rub, now: Date.now(), actor: creditActor(admin) }));
  if (!out || out.error) {
    ctx.json(ctx.res, 200, { ok: false, error: (out && out.error) || 'fail' });
    return true;
  }
  publishAdmin({ type: 'audit', action: 'credit' });
  ctx.json(ctx.res, 200, { ok: true, creditRub: out.creditRub });
  return true;
}

async function rollback(ctx, admin, body) {
  if (!confirmed(body)) {
    ctx.json(ctx.res, 409, { ok: false, error: 'Нужно подтверждение', needConfirm: true });
    return true;
  }
  const id = String(body.id || '');
  const state = await ctx.store.read();
  const row = findRollback(state, id);
  if (!row) {
    ctx.json(ctx.res, 404, { ok: false, error: 'Снимок не найден' });
    return true;
  }
  await ctx.store.update((cur) => ({
    state: { ...cur, settings: applyRollback(cur.settings, row.before) },
  }));
  await ctx.audit('settings_rollback', id, admin);
  publishAdmin({ type: 'audit', action: 'settings_rollback' });
  ctx.json(ctx.res, 200, { ok: true });
  return true;
}

async function pinRank(ctx, admin, body) {
  if (!confirmed(body)) {
    ctx.json(ctx.res, 409, { ok: false, error: 'Нужно подтверждение', needConfirm: true });
    return true;
  }
  const out = await ctx.store.update((cur) => setWatchFlag(cur, { infohash: body.infohash, flag: body.flag === 'ban' ? 'ban' : 'pin', on: body.on !== false }));
  if (!out || out.error) {
    const gone = out && out.error === 'unavailable';
    ctx.json(ctx.res, gone ? 409 : 200, {
      ok: false,
      error: gone ? 'Подбор раздач ещё не включён' : (out && out.error) || 'fail',
      available: !gone,
    });
    return true;
  }
  await ctx.audit('rank_' + (body.flag === 'ban' ? 'ban' : 'pin'), String(body.infohash || '').slice(0, 16), admin);
  publishAdmin({ type: 'rank' });
  ctx.json(ctx.res, 200, { ok: true });
  return true;
}

async function presence(ctx) {
  const body = await ctx.readBody(ctx.req);
  const parsed = parsePresence(body);
  const device = String(ctx.req.headers['x-device-id'] || body.deviceId || '');
  const token = String(ctx.req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const now = Date.now();
  const ip = ctx.clientIp ? ctx.clientIp(ctx.req) : '';
  const state = await ctx.store.read();
  let accountId = '';
  let rowId = '';
  if (token) {
    const caller = await ctx.deviceCaller(state, token, device, now);
    if (!caller || caller.error) {
      ctx.json(ctx.res, 401, { error: (caller && caller.error) || 'bad_token' });
      return true;
    }
    rowId = caller.rowId || '';
    const sub = state.subscriptions.find((s) => caller.code && s.id === caller.code.subscriptionId);
    accountId = sub ? sub.accountId : '';
  } else {
    const onlyInstall = parsed.events.length === 1 && parsed.events[0] === 'install';
    if (!onlyInstall || !parsed.diagnostics) {
      ctx.json(ctx.res, 401, { error: 'token_required' });
      return true;
    }
  }
  const rateKey = token ? 'd:' + deviceKey(device) : 'ip:' + ip;
  if (!allowRate(rateKey, now, token ? 30 : 6, 60 * 1000)) {
    ctx.json(ctx.res, 429, { error: 'rate' });
    return true;
  }
  if (rowId && ctx.noteSeen) await ctx.noteSeen(rowId, ip, false);
  if (!ctx.readOnly && (parsed.diagnostics || parsed.events.length)) {
    await ctx.store.update((cur) => ({
      state: ingestPresence(cur, { ...parsed, key: deviceKey(device || ip), accountId }, now),
    }));
  }
  publishAdmin({ type: 'device' });
  ctx.json(ctx.res, 200, { ok: true });
  return true;
}

const previews = new Map();
const PREVIEW_TTL_MS = 10 * 60 * 1000;
const PREVIEW_CAP = 20;

function prunePreviews(map, now) {
  for (const [key, item] of map) {
    if (!item || now - item.at > PREVIEW_TTL_MS) map.delete(key);
  }
}

/** Drops drafts older than 10 minutes and keeps at most PREVIEW_CAP, newest last. */
export function rememberPreview(map, row, now) {
  prunePreviews(map, now);
  if (!row || !row.id) return;
  map.set(row.id, { ...row, at: row.at || now });
  while (map.size > PREVIEW_CAP) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

async function sendCrashes(ctx) {
  const state = await ctx.store.read();
  const now = Date.now();
  const groups = (state.crashGroups || []).slice().sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
  ctx.json(ctx.res, 200, {
    ok: true,
    groups: groups.map((g) => ({
      id: g.id,
      status: g.status,
      count: g.count,
      devices: (g.devices || []).length,
      versions: g.versions || [],
      firstAt: g.firstAt,
      lastAt: g.lastAt,
      title: g.title,
      regression: !!g.regression,
      kind: g.kind || '',
      platforms: g.platforms || [],
      hourly: freshHourly(g, now),
    })),
  });
  return true;
}

async function sendCrashReports(ctx) {
  const id = ctx.url.searchParams.get('id') || '';
  const state = await ctx.store.read();
  const { group, occurrences } = crashDetail(state, id);
  ctx.json(ctx.res, 200, {
    ok: !!group,
    title: group ? group.title : '',
    occurrences,
    platforms: (group && group.platforms) || [],
    versions: (group && group.versions) || [],
    devices: group ? (group.devices || []).length : 0,
    count: group ? group.count : 0,
    firstAt: group ? group.firstAt : 0,
    lastAt: group ? group.lastAt : 0,
    status: group ? group.status : '',
    kind: group ? group.kind || '' : '',
    comment: group ? group.comment || '' : '',
    regression: !!(group && group.regression),
    draft: crashDraft(group),
  });
  return true;
}

/** Accounts behind the group's device keys. Needs the registry, so it stays out of the list poll. */
async function sendCrashUsers(ctx) {
  const id = ctx.url.searchParams.get('id') || '';
  const state = await ctx.store.read();
  const group = (state.crashGroups || []).find((g) => g.id === id) || null;
  let registry = null;
  let unavailable = false;
  if (ctx.store.registry && typeof ctx.store.registry.activeRowsByCode === 'function') {
    try {
      registry = await ctx.store.registry.activeRowsByCode();
    } catch {
      unavailable = true;
    }
  } else {
    unavailable = true;
  }
  // An empty answer here must not read as "nobody linked a device": the registry may simply be unreachable.
  ctx.json(ctx.res, 200, {
    ok: !!group && !unavailable,
    available: !unavailable,
    users: unavailable ? [] : crashAffectedUsers(group, registry, state.accounts),
    error: unavailable ? 'Реестр устройств недоступен' : '',
  });
  return true;
}

async function sendCrashLog(ctx) {
  const id = ctx.url.searchParams.get('id') || '';
  const reportId = ctx.url.searchParams.get('reportId') || '';
  const state = await ctx.store.read();
  const group = (state.crashGroups || []).find((g) => g.id === id) || null;
  const report = crashReport(state, id, reportId);
  ctx.send(ctx.res, 200, crashLogText(report, group) || 'нет лога', {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'content-disposition': 'attachment; filename="omp-crash-' + String(reportId || id).replace(/[^0-9a-zA-Z:.-]/g, '').slice(0, 40) + '.txt"',
  });
  return true;
}

/** The picture of one report, only if it really decodes to PNG or JPEG. Never a text page. */
async function sendCrashShot(ctx) {
  const id = ctx.url.searchParams.get('id') || '';
  const reportId = ctx.url.searchParams.get('reportId') || '';
  const state = await ctx.store.read();
  // ctx.readOnly is a property of the whole deployment, not of the signed-in person: the identity
  // check is the same role gate the POST routes use. Readers keep the crash text, never screen pixels.
  if (ctx.readOnly || roleOf(state.settings, ctx.adminOf(ctx.req)) !== 'full') {
    ctx.json(ctx.res, 403, { ok: false, error: 'reader' });
    return true;
  }
  const shot = crashShotBytes(state, id, reportId);
  if (!shot) {
    ctx.send(ctx.res, 404, 'нет снимка', { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    return true;
  }
  ctx.send(ctx.res, 200, shot.buf, { 'content-type': shot.type, 'cache-control': 'no-store' });
  return true;
}

async function sendCrashDraft(ctx) {  const id = ctx.url.searchParams.get('id') || '';
  const state = await ctx.store.read();
  const group = (state.crashGroups || []).find((g) => g.id === id);
  ctx.json(ctx.res, 200, { ok: !!group, text: crashDraft(group) });
  return true;
}

async function crashStatus(ctx, admin, body) {
  if (!confirmed(body)) {
    ctx.json(ctx.res, 409, { ok: false, error: 'Нужно подтверждение', needConfirm: true });
    return true;
  }
  const out = await ctx.store.update((cur) => {
    const r = setCrashStatus(cur, String(body.id || ''), String(body.status || ''));
    return { state: r.state, result: r.error ? { error: r.error } : { ok: true } };
  });
  if (out && out.error) {
    ctx.json(ctx.res, 200, { ok: false, error: out.error });
    return true;
  }
  await ctx.audit('crash_status', String(body.id || '') + ' ' + String(body.status || ''), admin);
  publishAdmin({ type: 'crash' });
  ctx.json(ctx.res, 200, { ok: true });
  return true;
}

function crashSend(ctx, status, value) {
  ctx.send(
    ctx.res,
    status,
    JSON.stringify(value),
    browserReadCors('/v1/crash', { 'content-type': 'application/json; charset=utf-8' }),
  );
}

async function crashPost(ctx) {
  const body = await ctx.readBody(ctx.req);
  const parsed = body && body.payload ? safePayload(body.payload) : body || {};
  if (parsed.diagnostics === '0' || parsed.diagnostics === false) {
    crashSend(ctx, 200, { ok: true, stored: false });
    return true;
  }
  const rawDevice = String(ctx.req.headers['x-device-id'] || '').slice(0, 128);
  const token = String(ctx.req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const now = Date.now();
  const ip = ctx.clientIp ? ctx.clientIp(ctx.req) : '';
  // IP first: changing X-Device-Id cannot buy another slot. A linked device is checked, an install without an account is stored.
  if (!allowRate('cip:' + (ip || 'unknown'), now, 6, 60 * 60 * 1000)) {
    crashSend(ctx, 429, { error: 'rate' });
    return true;
  }
  if (token) {
    const stateNow = await ctx.store.read();
    const caller = await ctx.deviceCaller(stateNow, token, rawDevice, now);
    if (!caller || caller.error) {
      crashSend(ctx, 401, { error: (caller && caller.error) || 'bad_token' });
      return true;
    }
  }
  const device = rawDevice ? deviceKey(rawDevice) : '';
  if (device && !allowRate('cdev:' + device, now, 6, 60 * 60 * 1000)) {
    crashSend(ctx, 429, { error: 'rate' });
    return true;
  }
  const saved = await ctx.store.update((cur) => {
    const r = ingestCrash(cur, { ...parsed, device }, now);
    return { state: r.state, result: { alert: r.alert, title: r.group.title } };
  });
  if (saved && saved.alert && ctx.notifyAdmins) {
    const state = await ctx.store.read();
    const text =
      saved.alert === 'regression'
        ? 'Регрессия сбоя: ' + saved.title
        : saved.alert === 'spike'
          ? 'Всплеск сбоев: ' + saved.title
          : 'Новый сбой: ' + saved.title;
    await ctx.notifyAdmins(state, text);
  }
  publishAdmin({ type: 'crash' });
  crashSend(ctx, 200, { ok: true, stored: true });
  return true;
}

function subsSend(ctx, status, value) {
  ctx.send(
    ctx.res,
    status,
    JSON.stringify(value),
    browserReadCors('/v1/subs/findings', { 'content-type': 'application/json; charset=utf-8' }),
  );
}

/**
 * A device reports what its subscription check found. A notice may only go to a person the server can
 * name, so an account is required: unlike /v1/crash, an anonymous report is useless here and is refused.
 */
async function subsFindingsPost(ctx) {
  const body = await ctx.readBody(ctx.req);
  const parsed = body && body.payload ? safePayload(body.payload) : body || {};
  const token = String(ctx.req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const rawDevice = String(ctx.req.headers['x-device-id'] || '').slice(0, 128);
  const now = Date.now();
  const ip = ctx.clientIp ? ctx.clientIp(ctx.req) : '';
  // the IP slot first: a new X-Device-Id must not buy another one. Generous: one report per subscription,
  // and a paid person may have dozens of subscriptions checked in the same minute.
  if (!allowRate('sfp:' + (ip || 'unknown'), now, 120, 60 * 1000)) {
    subsSend(ctx, 429, { error: 'rate' });
    return true;
  }
  if (!token) {
    subsSend(ctx, 401, { error: 'token_required' });
    return true;
  }
  const state = await ctx.store.read();
  const caller = await ctx.deviceCaller(state, token, rawDevice, now);
  if (!caller || caller.error) {
    subsSend(ctx, 401, { error: (caller && caller.error) || 'bad_token' });
    return true;
  }
  const sub = state.subscriptions.find((s) => caller.code && s.id === caller.code.subscriptionId);
  const accountId = sub ? sub.accountId : '';
  if (!accountId) {
    subsSend(ctx, 401, { error: 'no_account' });
    return true;
  }
  const device = rawDevice ? deviceKey(rawDevice) : '';
  if (device && !allowRate('sfd:' + device, now, 60, 60 * 1000)) {
    subsSend(ctx, 429, { error: 'rate' });
    return true;
  }
  const report = parseReport({ ...parsed, deviceId: rawDevice });
  if (!report.ok) {
    subsSend(ctx, 400, { error: report.error });
    return true;
  }
  const before = countNew(state, accountId, report);
  await ctx.store.update((cur) => ({ state: recordFindings(cur, accountId, report, now) }));
  publishAdmin({ type: 'subs' });
  subsSend(ctx, 200, { ok: true, stored: before });
  return true;
}

/**
 * RuStore п. 5.4: a person deletes their own account from inside the app. Proof of control is the device token
 * of a bound device, so the body only carries the acknowledgement the confirmation sheet asks for. The account's
 * own rows leave the database; accounting rows stay and lose the identifiers (accountPurge.mjs).
 */
async function accountDeletePost(ctx) {
  const now = Date.now();
  const ip = ctx.clientIp ? ctx.clientIp(ctx.req) : '';
  // the IP slot first: a fresh X-Device-Id must not buy another attempt
  if (!allowRate('adl:' + (ip || 'unknown'), now, 10, 60 * 1000)) {
    accountSend(ctx, 429, { error: 'rate' });
    return true;
  }
  const body = await ctx.readBody(ctx.req);
  // the phone client posts string fields, a hand-written caller may post a boolean
  if (!body || (body.ack !== true && String(body.ack) !== 'true')) {
    accountSend(ctx, 400, { error: 'ack_required' });
    return true;
  }
  const token = String(ctx.req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const rawDevice = String(ctx.req.headers['x-device-id'] || '').slice(0, 128);
  // п. 5.4 must also work for an account without a subscription, and such an account has no device token: the
  // second proof is the code the bot sent to the linked Telegram chat (accountCodePost).
  const code = String((body && body.code) || '').replace(/\D/g, '').slice(0, 6);
  if (!token && !code) {
    accountSend(ctx, 401, { error: 'token_required' });
    return true;
  }
  const secret = await ctx.tokenSecret();
  const state = await ctx.store.read();
  let accountId = '';
  if (token) {
    const caller = await ctx.deviceCaller(state, token, rawDevice, now);
    if (!caller || caller.error) {
      accountSend(ctx, 401, { error: (caller && caller.error) || 'bad_token' });
      return true;
    }
    const sub = state.subscriptions.find((s) => caller.code && s.id === caller.code.subscriptionId);
    accountId = sub ? sub.accountId : '';
    if (!accountId && caller.rowId && ctx.store.registry) {
      // a device whose subscription row is already gone: the registry row still names the account
      const row = await ctx.store.registry.deviceRow(caller.rowId);
      accountId = row && row.account_id ? String(row.account_id) : '';
    }
  } else {
    if (!rawDevice) {
      accountSend(ctx, 400, { error: 'bad_device' });
      return true;
    }
    const checked = await ctx.store.update((cur) => {
      const fresh = linkedAccount(cur, rawDevice);
      if (!fresh) return { state: cur, result: { ok: false, error: 'no_account' } };
      const out = verifyDeleteCode(cur, { accountId: fresh.id, code, secret, now });
      return { state: out.state, result: { ok: out.ok === true, error: out.error || '', accountId: fresh.id } };
    });
    if (!checked || !checked.ok) {
      accountSend(ctx, 401, { error: (checked && checked.error) || 'bad_code' });
      return true;
    }
    accountId = checked.accountId;
  }
  if (!accountId) {
    accountSend(ctx, 401, { error: 'no_account' });
    return true;
  }
  const device = rawDevice ? deviceKey(rawDevice) : '';
  if (device && !allowRate('add:' + device, now, 3, 60 * 60 * 1000)) {
    accountSend(ctx, 429, { error: 'rate' });
    return true;
  }
  const account = (state.accounts || []).find((a) => a && a.id === accountId) || {};
  const telegramId = String(account.telegramId || '');
  // a revoked device is gone from codes and linkedDevices but still names the account in the registry; its
  // reports belong to this account only up to the moment the binding ended, because the same phone can be
  // reactivated under another account
  let registryRows = [];
  if (ctx.store.query) {
    try {
      const rows = await ctx.store.query('SELECT device_id, status, bound_at, revoked_at FROM devices WHERE account_id = $1', [accountId]);
      registryRows = rows.rows || [];
    } catch (e) {
      registryRows = [];
    }
  }
  const out = await ctx.store.update(async (cur) => {
    // the device list is read from the transaction's own snapshot: a link stored a moment ago still names a
    // device of this account, and an account without a subscription is known only by linkedDevices
    const owners = accountCrashOwners(cur, accountId, registryRows);
    const purged = purgeAccount(cur, { accountId, telegramId, secret, crashHashes: owners.hashes, crashPast: owners.past });
    // the trail of the deletion itself carries the pseudonym, never the identifiers it just removed
    const audited = logAudit(purged.state, {
      action: 'account.delete',
      detail: purged.pseudo,
      now,
      actor: { kind: 'anon', id: purged.pseudo },
      accountId: purged.pseudo,
    });
    // store.update hands the after-hook a client object with a .query method, the purge module takes a function
    return {
      state: audited,
      result: purged.counts,
      after: (q) => purgeAccountSql((sql, params) => q.query(sql, params), { accountId, telegramId, pseudo: purged.pseudo }),
    };
  });
  // the account is already deleted and its own audit row was written inside that transaction, so a failure of
  // this extra trail line must not turn a finished deletion into a 500 with no events and no answer
  if (ctx.audit) {
    try {
      await ctx.audit('account_delete', 'account ' + deviceKey(accountId).slice(0, 8), 'device');
    } catch (e) {
      /* the deletion is committed; the extra line is not worth a failed answer */
    }
  }
  publishAdmin({ type: 'users' });
  publishAdmin({ type: 'desk' });
  accountSend(ctx, 200, { ok: true, removed: out });
  return true;
}

/**
 * RuStore п. 5.4 for an account that has no subscription, and therefore no device token: the proof moves to
 * Telegram. The code goes to the chat of the account this device is linked to, so only a person who can read
 * that chat can finish the deletion. The answer never says whether the device is known: a probe must not learn
 * which accounts exist.
 */
async function accountCodePost(ctx) {
  const now = Date.now();
  const ip = ctx.clientIp ? ctx.clientIp(ctx.req) : '';
  if (!allowRate('acq:' + (ip || 'unknown'), now, 10, 60 * 1000)) {
    accountSend(ctx, 429, { error: 'rate' }, '/v1/account/code');
    return true;
  }
  await ctx.readBody(ctx.req);
  const rawDevice = String(ctx.req.headers['x-device-id'] || '').slice(0, 128);
  const device = rawDevice ? deviceKey(rawDevice) : '';
  if (!device || !allowRate('acs:' + device, now, 3, 60 * 60 * 1000)) {
    accountSend(ctx, rawDevice ? 429 : 400, { error: rawDevice ? 'rate' : 'bad_device' }, '/v1/account/code');
    return true;
  }
  const state = await ctx.store.read();
  const known = linkedAccount(state, rawDevice);
  const telegramId = known ? String(known.telegramId || '') : '';
  if (!known || !telegramId) {
    accountSend(ctx, 404, { error: 'not_linked' }, '/v1/account/code');
    return true;
  }
  const secret = await ctx.tokenSecret();
  const issued = await ctx.store.update((cur) => {
    const fresh = linkedAccount(cur, rawDevice);
    if (!fresh || String(fresh.telegramId || '') !== telegramId) return { state: cur, result: null };
    const out = issueDeleteCode(cur, { accountId: fresh.id, deviceId: rawDevice, secret, now });
    return { state: out.state, result: { code: out.code, lang: fresh.lang || 'ru' } };
  });
  if (!issued || !issued.code) {
    accountSend(ctx, 404, { error: 'not_linked' }, '/v1/account/code');
    return true;
  }
  try {
    const delivered = ctx.sendUser ? await ctx.sendUser(telegramId, { text: deleteCodeText(issued.lang, issued.code), parseMode: '', inline: false, media: null }) : null;
    // telegramSend answers { ok: false } for a blocked bot instead of throwing, so the result is the only proof
    if (!delivered || delivered.ok !== true) {
      accountSend(ctx, 502, { error: 'send_failed' }, '/v1/account/code');
      return true;
    }
  } catch (e) {
    // the code is stored and useless without the letter: say so, the person can ask again
    accountSend(ctx, 502, { error: 'send_failed' }, '/v1/account/code');
    return true;
  }
  accountSend(ctx, 200, { ok: true, sent: true, ttlMs: DELETE_CODE_TTL_MS }, '/v1/account/code');
  return true;
}

/** The safety letter. Bot copy lives in admin templates; a code notice stays fixed text in two languages. */
export function deleteCodeText(lang, code) {
  const digits = String(code || '').slice(0, 6);
  if (lang === 'en') {
    return 'OMP account deletion code: ' + digits + '\nIt works for 10 minutes. If you did not ask for it, ignore this message.';
  }
  return 'Код удаления аккаунта OMP: ' + digits + '\nДействует 10 минут. Если ты его не запрашивал - просто игнорируй это сообщение.';
}

function accountSend(ctx, status, value, route) {
  ctx.send(
    ctx.res,
    status,
    JSON.stringify(value),
    browserReadCors(route || '/v1/account/delete', { 'content-type': 'application/json; charset=utf-8' }),
  );
}

function safePayload(text) {
  try {
    return JSON.parse(String(text || '{}'));
  } catch {
    return {};
  }
}

async function promoPost(ctx) {
  const body = await ctx.readBody(ctx.req);
  const device = String(ctx.req.headers['x-device-id'] || '');
  const token = String(ctx.req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const now = Date.now();
  const state = await ctx.store.read();
  const caller = await ctx.deviceCaller(state, token, device, now);
  if (!caller || caller.error) {
    ctx.json(ctx.res, 401, { error: (caller && caller.error) || 'bad_token' });
    return true;
  }
  const sub = state.subscriptions.find((s) => caller.code && s.id === caller.code.subscriptionId);
  if (!sub) {
    ctx.json(ctx.res, 404, { error: 'not_linked' });
    return true;
  }
  const rawCode = body.code || body.promo || '';
  const out = await ctx.store.update((cur) => {
    const hit = redeemReferralCode(cur, { code: rawCode, accountId: sub.accountId, deviceId: device, now });
    return hit || redeemPromo(cur, { code: rawCode, accountId: sub.accountId, now });
  });
  const err = out && out.error;
  if (!err && out && out.kind === 'referral' && ctx.copyRepo && ctx.sendUser) {
    const fresh = await ctx.store.read();
    const acc = (fresh.accounts || []).find((a) => a && a.id === sub.accountId);
    const rec = copyRecipient(fresh, sub.accountId, Date.now());
    const saved = await ctx.copyRepo.lookup('referral.bound', rec.state, rec.lang);
    if (saved && acc && acc.telegramId) {
      const applied = await ctx.copyRepo.apply(
        {
          id: 'referral.bound',
          state: rec.state,
          lang: rec.lang,
          vars: { ref_link: out.promoCode || '', name: acc.telegramName || acc.telegramUsername || '', promo: '' },
        },
        { text: '' },
      );
      if (applied.used === 'template' && applied.text) {
        try {
          await ctx.sendUser(acc.telegramId, applied);
        } catch (e) {
          /* the bind is already stored */
        }
      }
    }
  }
  ctx.json(ctx.res, 200, err ? { ok: false, error: err } : { ok: true, days: out.days || 0 });
  return true;
}

function rolloutSend(ctx, status, value) {
  ctx.send(ctx.res, status, JSON.stringify(value), browserReadCors('/v1/rollout', { 'content-type': 'application/json; charset=utf-8' }));
}

async function rollout(ctx) {
  const device = String(ctx.req.headers['x-device-id'] || '');
  if (!device) {
    rolloutSend(ctx, 400, { error: 'device' });
    return true;
  }
  const state = await ctx.store.read();
  const percent = state.settings && state.settings.betaPercent !== undefined && state.settings.betaPercent !== ''
    ? Number(state.settings.betaPercent)
    : 100;
  const clamped = Math.max(0, Math.min(100, Math.floor(Number.isFinite(percent) ? percent : 100)));
  rolloutSend(ctx, 200, { ok: true, beta: betaCohort(device, clamped), percent: clamped });
  return true;
}

async function broadcastPreview(ctx, body) {
  const text = String(body.text || '').trim().slice(0, 1000);
  if (text.length < 2) {
    ctx.json(ctx.res, 200, { ok: false, error: 'Пустой текст' });
    return true;
  }
  const segment = ['all', 'active', 'lapsed'].indexOf(body.segment) >= 0 ? body.segment : 'all';
  const state = await ctx.store.read();
  const ids = broadcastAudience(state, segment, Date.now());
  const now = Date.now();
  const id = deviceKey(text + ':' + segment + ':' + now);
  rememberPreview(previews, { id, text, ids, at: now }, now);
  ctx.json(ctx.res, 200, { ok: true, id, count: ids.length, sample: ids.slice(0, 5) });
  return true;
}

async function broadcastSend(ctx, admin, body) {
  if (!confirmed(body)) {
    ctx.json(ctx.res, 409, { ok: false, error: 'Нужно подтверждение', needConfirm: true });
    return true;
  }
  const now = Date.now();
  prunePreviews(previews, now);
  const row = previews.get(String(body.id || ''));
  if (!row || now - row.at > PREVIEW_TTL_MS) {
    ctx.json(ctx.res, 200, { ok: false, error: 'Черновик устарел. Откройте предпросмотр снова.' });
    return true;
  }
  if (row.ids.length > 2000) {
    ctx.json(ctx.res, 200, { ok: false, error: 'Слишком много получателей: ' + row.ids.length + '. Лимит 2000. Сузьте сегмент.' });
    return true;
  }
  previews.delete(String(body.id || ''));
  const state = await ctx.store.read();
  let sent = 0;
  let failed = 0;
  if (ctx.notifyAdmins) {
    for (let i = 0; i < row.ids.length; i++) {
      const n = await ctx.notifyAdmins(state, [{ chatId: row.ids[i], text: row.text }]);
      if (n) sent += Number(n) || 0;
      else failed += 1;
    }
  }
  await ctx.audit('broadcast', sent + '/' + failed + ' ' + row.text.slice(0, 80), admin);
  publishAdmin({ type: 'audit', action: 'broadcast' });
  ctx.json(ctx.res, 200, { ok: failed === 0 && sent === row.ids.length, sent, failed });
  return true;
}

async function sendLogins(ctx) {
  const state = await ctx.store.read();
  ctx.json(ctx.res, 200, { ok: true, rows: (state.loginJournal || []).slice(-50).reverse() });
  return true;
}
