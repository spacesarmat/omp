import { createServer } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN_SECTIONS } from './adminSections.mjs';
import { readCappedBody } from './httpBody.mjs';
import { applyReferralPost, claimReferralNotices, publicReferral, referralCodeFor, restoreReferralNotices } from './referralAdmin.mjs';
import { homePayload, userPayload } from './adminApi.mjs';
import {
  accountByDevice,
  activate,
  adminFind,
  appendSupportMessage,
  applyPayment,
  createPromo,
  createPromos,
  formatCode,
  grantDays,
  issueActivation,
  issueMany,
  grantDaysMany,
  revokePromos,
  bulkIds,
  pageAudit,
  pageFails,
  pagePayments,
  phoneBill,
  setAutoRenew,
  promosCsv,
  subscriptionsCsv,
  usersCsv,
  logAudit,
  logWebhook,
  codeWithinLimit,
  overLimitReason,
  baseChangeImpact,
  baseDevices,
  deviceAccess,
  dueReminders,
  markReminder,
  mskDate,
  mskDateTime,
  releaseReminder,
  subAccess,
  openAppUrl,
  paymentsCsv,
  revokePromo,
  codeAccess,
  legacyUpgrade,
  sessionForDevice,
  rememberSupportReply,
  rememberTelegramProfile,
  startAdminPanelLogin,
  startDeviceLink,
  claimLinkedDevice,
  subscriptionView,
  telegramDisplay,
  monitorMaxFor,
  supportThread,
  closeSupportThread,
  SUPPORT_CLOSED_TEXT,
  takeAdminPanelLogin,
  takeCliAdminLogin,
  unbindCode,
  telegramForDevice,
  unlinkDeviceTelegram,
  findAccount,
  accountByTelegram,
  settleReferrals,
} from './logic.mjs';
import {
  adminBroadcast,
  adminNotifyEnabled,
  botCallback,
  botDeepLink,
  botReply,
  copyRecipient,
  daysText,
  grantUserMessage,
  isPrivateChat,
  mainKeyboard,
  paymentUserMessage,
  pendingUserText,
  parseAction,
  rejectUserText,
  paymentAdminNotices,
  reminderMessage,
  serviceDownNotices,
  telegramOf,
} from './bot.mjs';
import { copyText, normalizeLang, plainText, str } from './botCopy.mjs';
import {
  botPollDisabledLine,
  botPollEnabled,
  botPollSnapshot,
  notePollError,
  conflictLogLine,
  isGetUpdatesConflict,
  noteBotPollOk,
  noteGetUpdatesConflict,
} from './botPoll.mjs';
import { createChangelogSource } from './changelog.mjs';
import { ALLOWED_UPDATES, channelFromEnv, pinNotice, pinNoticeFailedLine } from './channelPins.mjs';
import { codeHash, normalizeCode, randomId, sha256 } from './crypto.mjs';
import { createCryptoInvoice, cryptoPayCredentials, cryptoPaySignatureMode, paidInvoice } from './cryptoPay.mjs';
import { applyRateSettings, donateRateWait, ensureRates, normalizeRateSettings, priceRateDiff, rateAuditText, ratePinError } from './rates.mjs';
import { countryCode, cryptoOffered, starCheckoutDecision } from './payMethods.mjs';
import { quotePurchase } from './logic.mjs';
import { goPage } from './go.mjs';
import {
  confirmPendingPayment,
  rejectPendingPayment,
  resetSwaps,
  revokeDevice,
  cloneMark,
  revokeNoticeText,
  grantBonus,
  removeBonus,
  setDeviceLimit,
  subtractDays,
} from './deviceAdmin.mjs';
import { isAccessToken } from './registry.mjs';
import {
  basicAuthHeader,
  indexerByLink,
  indexerOf,
  jackettIndexerTimeoutMs,
  jackettSearchDeadlineMs,
  restoreJackett,
  safeTorznabCat,
  searchJackett,
  searchJacRed,
  searchBitmagnet,
  stripJackett,
} from './jackett.mjs';
import { sendMail } from './mail.mjs';
import { loginPage } from './panel.mjs';
import {
  activateLimitConfig,
  claimLimitConfig,
  tokenLimitConfig,
  adsConfigLimitConfig,
  clientIp,
  createActivateLimiter,
  createRateLimit,
  createSearchCache,
  mergeSettings,
  probeAllServices,
  validBase,
  sourceEnabled,
} from './services.mjs';
import { DHT_PROBE_INFOHASH, DHT_WINDOW_MS, dhtConfig, dhtPerMinute, probeDhtSidecar, queryDhtPeers, validDhtPerMinute } from './dhtPeers.mjs';
import { createPgSeedCache, listPopularSeedProbes } from './db/pg/seedProbeSql.mjs';
import { createCrowdRepo } from './db/pg/seedCrowdSql.mjs';
import { CROWD_CACHE_TTL_MS, crowdDeviceKey } from './seedCrowd.mjs';
import { createPlaybackStore } from './db/pg/playbackSql.mjs';
import { parseProgressBody, parseProgressQuery } from './playbackProgress.mjs';
import { createSyncStore, maySync, parseSyncBody, syncAudience } from './deviceSync.mjs';
import { mainSubscription } from './logic.mjs';
import { runSubsNotices } from './subsNotify.mjs';
import { createSyncV2Store, legacyMutationId, parseSyncV2Body } from './deviceSyncV2.mjs';
import { createSyncSocket } from './syncSocket.mjs';
import { createPresenceStore, parsePresenceInput } from './playbackPresence.mjs';
import { createCacheRepo } from './db/pg/cacheNodesSql.mjs';
import { cacheEnabled } from './cacheNodes.mjs';
import { isCachePath, routeCache } from './cacheHttp.mjs';
import { isBotCopyPath, routeBotCopy } from './botCopyHttp.mjs';
import { botCopyRepoFor } from './botCopyStore.mjs';
import { browserReadCors, handleDesk, isBrowserRead } from './deskHttp.mjs';
import { publishAdmin } from './adminLive.mjs';
import { diskAlert, diskRatio, pushRollback, recentFailCount, recordProbes, roleOf, snapshotSettings, spikeAlert } from './desk.mjs';
import { loginNote } from './crashIn.mjs';
import { monitorEnv } from './monitorChecks.mjs';
import { createWatchRepo, parseSignalBody, rankSearchXml, voterHash } from './db/pg/watchSql.mjs';
import { scoreOf, watchRankEnabled } from './watchRank.mjs';
import { startWatchFollow } from './watchFollow.mjs';
import { defaultSeedTransport } from './seedProbeNet.mjs';
import { SEED_DEVICE_MAX, SEED_DEVICE_WINDOW_MS, SEED_CHECK_BUDGET_MS, createBitmagnetCountsCache, createMemorySeedCache, createTrackerGate, parseSeedRequest, runSeedCheck } from './seedProbe.mjs';
import { createBitmagnetSource } from './bitmagnetSource.mjs';
import { startSeedRefresh } from './seedRefresh.mjs';
import { bindDhtStats, dhtStatsView, noteDhtRequest, readyDhtStats, shutdownDhtStats } from './dhtStats.mjs';
import { openStore, toStore } from './db/index.mjs';
import { moveSecretsOutOfDb, secretViews, withEnvSecrets } from './envSecrets.mjs';
import { isEmptyNotice, isTestNotification, noticeTypeOk, notificationAuthentic } from './yoomoney.mjs';
import {
  accountSupported,
  applyDonateSettings,
  applyDonation,
  confirmDonateHold,
  cryptoDonateOpen,
  donateCryptoLinkLive,
  donateCsv,
  donateNoticeText,
  donateDisplayName,
  donateReport,
  donateStarCheckout,
  donateThanksText,
  hideDonateField,
  markDonateRefund,
  publicThanks,
  rememberDonateInvoice,
} from './donate.mjs';
import { isReadOnlyError, readOnlyMode, readOnlyStore } from './readOnly.mjs';

/** Browser return from the payment page. It never grants access: only a verified notice does. */
const YOOMONEY_RETURN =
  'OMP не включает подписку по переходу из браузера.\n' +
  'Подписка появится в боте после уведомления ЮMoney о зачислении.\n' +
  'Отмена или неоплаченная страница ничего не меняет.\n';
import { adminAuthConsumedPath, createAdminAuthMemory, flushCliConsumedToStore } from './adminAuthMemory.mjs';
import { backupConfig, startPgBackups, validBackupEveryHours, validBackupKeepDays } from './pgBackup.mjs';
import {
  adsConfig,
  adsSettingsDiff,
  applyAdsSettings,
  decodeAdImage,
  etagMatches,
  etagOf,
  isAdImageId,
  mskDay,
  parseAdEvents,
  publicAdsConfig,
  removeBanner,
  saveBanner,
  summarizeAdStats,
  usedImageIds,
  AD_CONFIG_TTL_SEC,
  AD_STATS_DAYS,
} from './ads.mjs';
import { createMonitor, legacyAlertsOn, monitorEnabled, saveMonitorConfig } from './monitor.mjs';

const EMPTY_RSS = '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel></channel></rss>';
const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));
const SPA_INDEX = join(PUBLIC_DIR, 'index.html');
const searchRate = createRateLimit(30, 60 * 1000);
const searchCache = createSearchCache(45 * 1000);
/** POST /v1/ads/event per IP: the app sends a batch every 30 seconds at most. */
const adEventRate = createRateLimit(30, 60 * 1000);

function wantsJson(req) {
  const accept = String(req.headers.accept || '');
  const type = String(req.headers['content-type'] || '');
  return accept.indexOf('application/json') >= 0 || type.indexOf('application/json') >= 0;
}

function mimeFor(file) {
  const ext = extname(file);
  if (ext === '.js') return 'application/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.woff2') return 'font/woff2';
  return 'application/octet-stream';
}

function serveSpa(res) {
  if (!existsSync(SPA_INDEX)) return false;
  send(res, 200, readFileSync(SPA_INDEX), { 'content-type': 'text/html; charset=utf-8' });
  return true;
}

function adminSectionPage(path) {
  const section = path.match(/^\/admin\/([a-z0-9-]+)$/);
  return !!(section && ADMIN_SECTIONS.indexOf(section[1]) >= 0 && section[1] !== 'home');
}

function servePublic(path, res) {
  const staticFile = path.indexOf('/admin/assets/') === 0 || path === '/admin/logo.svg' || path === '/admin/tunnel.svg';
  if (!staticFile && path !== '/admin/' && path !== '/admin') return false;
  if (!existsSync(PUBLIC_DIR)) return false;
  if (path === '/admin' || path === '/admin/') return serveSpa(res);
  const rel = path.replace(/^\/admin\//, '');
  if (rel.indexOf('..') >= 0) return false;
  const file = join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR) || !existsSync(file)) return false;
  send(res, 200, readFileSync(file), { 'content-type': mimeFor(file) });
  return true;
}

const sessions = new Map();

function cookie(req, name) {
  const raw = req.headers.cookie || '';
  const parts = raw.split(';');
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].trim();
    if (p.indexOf(name + '=') === 0) return decodeURIComponent(p.slice(name.length + 1));
  }
  return '';
}

function adminHttps(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (proto) return proto === 'https';
  if (req.socket && req.socket.remoteAddress) return !!req.socket.encrypted;
  const origin = String(process.env.BILLING_PUBLIC_ORIGIN || '');
  return origin.indexOf('https://') === 0;
}

function adminCookieName(req) {
  return adminHttps(req) ? '__Host-omp_admin' : 'omp_admin';
}

/** HTTPS uses a host-prefixed cookie. Documented HTTP LAN access keeps the compatible cookie. */
function adminSetCookie(req, id, maxAge) {
  let value = adminCookieName(req) + '=' + encodeURIComponent(id) + '; HttpOnly; SameSite=Lax; Path=/';
  if (adminHttps(req)) value += '; Secure';
  if (maxAge !== undefined) value += '; Max-Age=' + maxAge;
  return value;
}

function adminOf(req) {
  const id = cookie(req, adminCookieName(req));
  const row = sessions.get(id);
  if (!row || row.exp < Date.now()) {
    if (row) sessions.delete(id);
    return null;
  }
  row.lastSeen = Date.now();
  row.id = id;
  return row;
}

function listSessions() {
  const now = Date.now();
  const out = [];
  for (const [id, row] of sessions) {
    if (row.exp < now) {
      sessions.delete(id);
      continue;
    }
    const actor = row.via === 'cli'
      ? { kind: 'admin', id: 'cli', label: 'cli' }
      : row.telegramId
        ? { kind: 'admin', id: String(row.telegramId), label: String(row.telegramId) }
        : { kind: 'admin', id: '', label: 'панель' };
    out.push({
      id,
      createdAt: row.createdAt || 0,
      lastSeen: row.lastSeen || row.createdAt || 0,
      exp: row.exp,
      actor,
    });
  }
  out.sort((a, b) => b.lastSeen - a.lastSeen);
  return out;
}

function takeFlash(admin, sid) {
  const code = admin.flash || '';
  const promo = admin.flashPromo || '';
  const flash = admin.flashText || '';
  const error = admin.flashError || '';
  if (code || promo || flash || error) {
    sessions.set(sid, {
      csrf: admin.csrf,
      exp: admin.exp,
      createdAt: admin.createdAt,
      lastSeen: Date.now(),
      telegramId: admin.telegramId || '',
      via: admin.via || '',
    });
  }
  return { code, promo, flash, error };
}

function adminActor(admin) {
  if (admin && admin.via === 'cli') return { kind: 'admin', id: 'cli', label: 'cli' };
  const id = admin && admin.telegramId ? String(admin.telegramId) : '';
  if (id) return { kind: 'admin', id, label: id };
  return { kind: 'admin', id: '', label: 'панель' };
}

/** Registry devices of every subscription of an account (the admin user card reads them synchronously). */
async function accountDevices(store, state, accountId) {
  const out = new Map();
  const account = findAccount(state, accountId);
  if (!account) return out;
  const subs = state.subscriptions.filter((s) => s.accountId === account.id);
  for (let i = 0; i < subs.length; i++) out.set(subs[i].id, await store.registry.listDevices(subs[i].id));
  return out;
}

const loginPromptHits = new Map();

/** At most 3 panel-login prompts per IP per 10 minutes, before any Telegram message is sent. */
function loginPromptAllowed(ip, now) {
  const key = String(ip || 'unknown');
  const prev = loginPromptHits.get(key) || [];
  const arr = prev.filter((t) => now - t < 10 * 60 * 1000);
  if (arr.length >= 3) {
    loginPromptHits.set(key, arr);
    return false;
  }
  arr.push(now);
  loginPromptHits.set(key, arr);
  return true;
}

function audit(file, action, detail, admin, extra) {
  const id = (extra && extra.id) || randomId();
  return toStore(file)
    .update((state) => {
      let next = logAudit(state, {
        id,
        action,
        detail,
        now: Date.now(),
        actor: adminActor(admin),
        accountId: extra && extra.accountId,
        diff: extra && extra.diff,
      });
      if (extra && extra.before) next = pushRollback(next, { id, at: Date.now(), before: extra.before });
      return { state: next, result: { id } };
    })
    .then((result) => {
      publishAdmin({ type: 'audit', action, id });
      return result;
    });
}

const BODY_LIMIT_BYTES = 8 * 1024 * 1024;
const JSON_BODY_LIMIT_BYTES = 256 * 1024;

async function readBody(req, maxBytes = JSON_BODY_LIMIT_BYTES, asText) {
  const chunks = [];
  let raw;
  if (typeof req.on === 'function' && typeof req.resume === 'function') {
    raw = await new Promise((resolve, reject) => {
      let size = 0;
      const cleanup = () => {
        req.removeListener('data', onData);
        req.removeListener('end', onEnd);
        req.removeListener('error', onError);
        req.removeListener('aborted', onAborted);
      };
      const onData = (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          cleanup();
          req.resume();
          const err = new Error('body too large');
          err.code = 'BODY_TOO_LARGE';
          reject(err);
          return;
        }
        chunks.push(chunk);
      };
      const onEnd = () => {
        cleanup();
        resolve(Buffer.concat(chunks).toString('utf8'));
      };
      const onError = (err) => {
        cleanup();
        reject(err);
      };
      const onAborted = () => {
        cleanup();
        reject(new Error('request aborted'));
      };
      req.on('data', onData);
      req.on('end', onEnd);
      req.on('error', onError);
      req.on('aborted', onAborted);
    });
  } else {
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('body too large');
        err.code = 'BODY_TOO_LARGE';
        throw err;
      }
      chunks.push(chunk);
    }
    raw = Buffer.concat(chunks).toString('utf8');
  }
  if (asText) return raw;
  const type = String(req.headers['content-type'] || '');
  if (type.indexOf('application/json') >= 0) {
    try {
      return JSON.parse(raw || '{}');
    } catch (e) {
      return {};
    }
  }
  const params = new URLSearchParams(raw);
  const out = {};
  for (const [k, v] of params) out[k] = v;
  return out;
}

/**
 * webOS loads ads with XHR from another origin. Only these public read-only GETs allow any origin, and never
 * with credentials. POST /v1/ads/event and every authenticated route stay closed.
 */
function adsCors(headers) {
  return Object.assign({ 'access-control-allow-origin': '*' }, headers || {});
}

function send(res, status, body, headers) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  // nosniff on every answer, not only on the ad images: the search feed goes out as application/xml and the
  // exports as text/csv, and a browser that opens one of those directly must never decide it is HTML
  res.writeHead(status, { 'content-length': buf.length, 'x-content-type-options': 'nosniff', ...(headers || {}) });
  // HEAD is routed as GET. Content-Length stays the GET size; the body does not.
  if (res.headOnly) return res.end();
  res.end(buf);
}

function json(res, status, value) {
  send(res, status, JSON.stringify(value), { 'content-type': 'application/json; charset=utf-8' });
}

/** First 8 hex chars of sha256(device id). Empty id stays "-". The id itself is never logged. */
export function deviceLogId(deviceId) {
  const id = String(deviceId == null ? '' : deviceId);
  if (!id) return '-';
  return sha256(id).slice(0, 8);
}

/** One line per POST /v1/seed-check. Counts only. No token, no infohash, no tracker address. */
export function formatSeedLog(status, ms, deviceId, counts) {
  const code = Number(status);
  const st = Number.isFinite(code) ? String(Math.max(0, Math.min(599, Math.floor(code)))) : '0';
  const n = Number(ms);
  const dur = Number.isFinite(n) && n >= 0 ? String(Math.min(600000, Math.floor(n))) : '0';
  const c = counts || {};
  const bit = (v) => {
    const x = Math.floor(Number(v) || 0);
    return String(x > 0 ? x : 0);
  };
  return (
    'seed-check status=' +
    st +
    ' ms=' +
    dur +
    ' asked=' +
    bit(c.asked) +
    ' cache=' +
    bit(c.cache) +
    ' live=' +
    bit(c.live) +
    ' dht=' +
    bit(c.dht) +
    ' bitmagnet=' +
    bit(c.bitmagnet) +
    ' crowd=' +
    bit(c.crowd) +
    ' device=' +
    deviceLogId(deviceId) +
    '\n'
  );
}

/** One line per GET /v1/dht-peers. Status and duration only. No token, no infohash. */
export function formatDhtLog(status, ms, deviceId) {
  const code = Number(status);
  const st = Number.isFinite(code) ? String(Math.max(0, Math.min(599, Math.floor(code)))) : '0';
  const n = Number(ms);
  const dur = Number.isFinite(n) && n >= 0 ? String(Math.min(600000, Math.floor(n))) : '0';
  return 'dht status=' + st + ' ms=' + dur + ' device=' + deviceLogId(deviceId) + '\n';
}

function searchCount(value, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return '0';
  return String(Math.min(max, Math.floor(n)));
}

function indexerLogCount(indexers, key) {
  if (!indexers) return '-';
  const n = Number(indexers[key]);
  if (!Number.isFinite(n) || n < 0) return '-';
  return String(Math.min(1000, Math.floor(n)));
}

/**
 * One stderr line for a finished POST /v1/search.
 * Only numbers and fixed tokens: no query text, device id, token, key, or address.
 */
export function formatSearchLog(row) {
  const r = row || {};
  const at =
    typeof r.at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(r.at) ? r.at : new Date().toISOString();
  const source = r.source === 'jacred' || r.source === 'jackett' || r.source === 'bitmagnet' ? r.source : '-';
  const device = typeof r.device === 'string' && /^[0-9a-f]{8}$/.test(r.device) ? r.device : '-';
  return (
    'search route=/v1/search' +
    ' at=' +
    at +
    ' source=' +
    source +
    ' status=' +
    searchCount(r.status, 599) +
    ' ms=' +
    searchCount(r.ms, 86400000) +
    ' results=' +
    searchCount(r.results, 1000000) +
    ' indexers_ok=' +
    indexerLogCount(r.indexers, 'ok') +
    ' indexers_fail=' +
    indexerLogCount(r.indexers, 'failed') +
    ' indexers_timeout=' +
    indexerLogCount(r.indexers, 'timedOut') +
    ' abort=' +
    (r.abort ? '1' : '0') +
    ' device=' +
    device +
    ' qlen=' +
    searchCount(r.qlen, 1000000) +
    '\n'
  );
}

function torznabItemCount(xml) {
  const found = String(xml || '').match(/<item\b/gi);
  return found ? found.length : 0;
}

/**
 * One search log, on `res` 'finish' or 'close', whichever comes first.
 * `close` before 'finish' is abort=1 (the body can still be buffered after end()).
 * A test double with no events is logged when the handler arms the line.
 * `req` 'close' after a finished body is not a drop: the socket is still open.
 */
function attachSearchLog(req, res) {
  const hasResEvents = !!(res && typeof res.on === 'function');
  let armed = false;
  let wrote = false;
  let seenFinish = false;
  let closedBeforeFinish = false;
  let reqDropped = false;
  let emit = null;
  const noteReq = () => {
    if (req && req.aborted) reqDropped = true;
    const socket = req && req.socket;
    if (socket && socket.destroyed && res && !res.writableFinished && !seenFinish) reqDropped = true;
  };
  const flush = () => {
    if (wrote || !armed || !emit) return;
    if (!hasResEvents) {
      wrote = true;
      emit(reqDropped);
      return;
    }
    if (!seenFinish && !closedBeforeFinish) return;
    wrote = true;
    emit(closedBeforeFinish || reqDropped);
  };
  if (req && typeof req.on === 'function') {
    req.on('aborted', () => {
      reqDropped = true;
    });
    req.on('close', noteReq);
  }
  if (hasResEvents) {
    res.on('finish', () => {
      seenFinish = true;
      flush();
    });
    res.on('close', () => {
      if (!seenFinish) closedBeforeFinish = true;
      flush();
    });
  }
  return {
    arm(fn) {
      emit = fn;
      armed = true;
      flush();
    },
  };
}

function headerValue(res, name) {
  const h = res && res.headers;
  if (!h) return '';
  if (typeof h.get === 'function') return String(h.get(name) || '');
  const want = String(name || '').toLowerCase();
  const keys = Object.keys(h);
  for (let i = 0; i < keys.length; i++) {
    if (String(keys[i]).toLowerCase() === want) return String(h[keys[i]] || '');
  }
  return '';
}

/** Indexer id from `/indexers/<id>/` or `/dl/<id>/`. The restored URL is not logged: it carries the API key. */
function indexerLabel(link, fallback) {
  const raw = String(link || '');
  const api = /\/indexers\/([^/?#]+)\//.exec(raw);
  const dl = /\/dl\/([^/?#]+)/.exec(raw);
  const id = (api && api[1]) || (dl && dl[1]) || '';
  if (/^[A-Za-z0-9._~-]{1,80}$/.test(id)) return id;
  return fallback || 'jackett';
}

const TORRENT_TIMEOUT_MS = 20000;
const TORRENT_MAX_BYTES = 5 * 1024 * 1024;

function downloadError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

function redirectHeaders(headers, sameOrigin) {
  if (sameOrigin) return headers;
  const out = { ...(headers || {}) };
  for (const name of Object.keys(out)) {
    if (name.toLowerCase() === 'authorization') delete out[name];
  }
  return out;
}

function privateV4(parts) {
  const a = parts[0];
  const b = parts[1];
  const c = parts[2];
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && ((b === 0 && (c === 0 || c === 2)) || b === 168)) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}

function privateIp(raw) {
  let ip = String(raw || '').toLowerCase();
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  if (isIP(ip) === 4) return privateV4(ip.split('.').map(Number));
  if (isIP(ip) !== 6) return true;
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) return true;
  const first = parseInt(ip.split(':')[0] || '0', 16);
  return (first & 0xffc0) === 0xfe80 || (first & 0xfe00) === 0xfc00 || (first & 0xff00) === 0xff00;
}

function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new DOMException('aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new DOMException('aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

async function assertExternalRedirect(target, lookup, signal) {
  if (target.protocol !== 'https:' || target.username || target.password) throw downloadError('bad_redirect');
  const host = target.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (privateIp(host)) throw downloadError('bad_redirect');
    return [{ address: host, family: isIP(host) }];
  }
  let rows;
  try {
    rows = await abortable(lookup(host, { all: true }), signal);
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    throw downloadError('bad_redirect');
  }
  if (!Array.isArray(rows) || !rows.length || rows.some((row) => privateIp(row && row.address))) throw downloadError('bad_redirect');
  return rows;
}

export function pinnedHttpsRequest(url, init, addresses, requestImpl) {
  const target = new URL(url);
  const address = addresses[0];
  const host = target.hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve, reject) => {
    const req = requestImpl(
      {
        protocol: 'https:',
        hostname: host,
        servername: host,
        port: target.port || 443,
        path: target.pathname + target.search,
        method: init.method || 'GET',
        headers: { ...(init.headers || {}), Host: target.host },
        lookup: (_hostname, options, cb) => {
          if (options && options.all) cb(null, addresses);
          else cb(null, address.address, address.family);
        },
        agent: false,
      },
      (res) => {
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          headers: res.headers,
          body: Readable.toWeb(res),
          arrayBuffer: async () => {
            const chunks = [];
            for await (const chunk of res) chunks.push(chunk);
            const buf = Buffer.concat(chunks);
            return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
          },
        });
      },
    );
    req.on('error', reject);
    if (init.signal) {
      if (init.signal.aborted) req.destroy(new DOMException('aborted', 'AbortError'));
      else init.signal.addEventListener('abort', () => req.destroy(new DOMException('aborted', 'AbortError')), { once: true });
    }
    if (init.body) req.write(init.body);
    req.end();
  });
}

function requestExternal(net, url, init, addresses, requestImpl) {
  if (requestImpl) return pinnedHttpsRequest(url, init, addresses, requestImpl);
  if (net === fetch) return pinnedHttpsRequest(url, init, addresses, httpsRequest);
  return net(url, init);
}

/**
 * Jackett sometimes answers a download with a redirect to a magnet. Follow one http(s) hop,
 * and stop when Location is a magnet so the phone can add it. Credentials stay on the indexer's origin.
 */
async function fetchDownload(net, url, headers, signal, lookup, requestImpl) {
  const first = await net(url, { headers, redirect: 'manual', signal });
  const status = first.status || 0;
  const loc = headerValue(first, 'location');
  if (status >= 300 && status < 400 && /^magnet:/i.test(loc)) {
    return { kind: 'magnet', magnet: loc, status, res: first };
  }
  if (status >= 300 && status < 400 && /^https?:/i.test(loc)) {
    const from = new URL(url);
    const target = new URL(loc, from);
    const sameOrigin = target.origin === from.origin;
    const addresses = sameOrigin ? [] : await assertExternalRedirect(target, lookup || dnsLookup, signal);
    const second = sameOrigin
      ? await net(target.href, { headers, redirect: 'manual', signal })
      : await requestExternal(net, target.href, { headers: redirectHeaders(headers, false), redirect: 'manual', signal }, addresses, requestImpl);
    const status2 = second.status || 0;
    const loc2 = headerValue(second, 'location');
    if (status2 >= 300 && status2 < 400 && /^magnet:/i.test(loc2)) {
      return { kind: 'magnet', magnet: loc2, status: status2, res: second };
    }
    return { kind: 'file', status: status2, res: second };
  }
  return { kind: 'file', status, res: first };
}

function readDownloadBody(res, maxBytes) {
  return readCappedBody(res, maxBytes, 'too_large');
}

/** getUpdates long-polls 25 s; the request as a whole gets 40 s. */
export const TG_POLL_TIMEOUT_MS = 40000;
/** sendMessage and getChat. */
export const TG_SEND_TIMEOUT_MS = 15000;

/**
 * One Telegram Bot API call with a hard deadline: `{ res, data }` (data is {} when the body is not
 * JSON). AbortSignal.timeout aborts a real fetch; the race also ends a fetch that ignores the signal,
 * so a stuck connection can never hang the bot loop. Rejects with name TimeoutError.
 */
export async function telegramCall(net, url, init, timeoutMs) {
  const signal = AbortSignal.timeout(Math.max(1, Number(timeoutMs) || TG_SEND_TIMEOUT_MS));
  let onAbort = null;
  const expired = new Promise((resolve, reject) => {
    onAbort = () => {
      const err = new Error('telegram request timed out');
      err.name = 'TimeoutError';
      reject(err);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
  const work = (async () => {
    const res = await net(url, { ...(init || {}), signal });
    let data = {};
    try {
      data = await res.json();
    } catch (e) {
      data = {};
    }
    return { res, data: data || {} };
  })();
  // A request that fails after the deadline must not become an unhandled rejection.
  work.catch(() => {});
  try {
    return await Promise.race([work, expired]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function telegramSend(token, chatId, text, fetchImpl, opts) {
  if (!token || !chatId) return { ok: false, messageId: 0 };
  const o = opts || {};
  if (o.media && o.media.url) {
    const kind = o.media.kind === 'video' ? 'video' : 'photo';
    const mediaBody = { chat_id: chatId, caption: text || '' };
    mediaBody[kind] = o.media.url;
    if (o.parseMode) mediaBody.parse_mode = o.parseMode;
    if (o.inline) mediaBody.reply_markup = o.inline;
    else if (o.keyboard) mediaBody.reply_markup = o.keyboard;
    const { res, data } = await telegramCall(
      fetchImpl,
      'https://api.telegram.org/bot' + token + '/' + (kind === 'video' ? 'sendVideo' : 'sendPhoto'),
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(mediaBody) },
      o.timeoutMs || TG_SEND_TIMEOUT_MS,
    );
    const messageId = data && data.result && data.result.message_id ? data.result.message_id : 0;
    return { ok: !!(res.ok && data.ok !== false && messageId), messageId };
  }
  const body = { chat_id: chatId, text, disable_web_page_preview: true };
  if (o.parseMode) body.parse_mode = o.parseMode;
  if (o.inline) body.reply_markup = o.inline;
  else if (o.keyboard) body.reply_markup = o.keyboard;
  const { res, data } = await telegramCall(
    fetchImpl,
    'https://api.telegram.org/bot' + token + '/sendMessage',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    (opts && opts.timeoutMs) || TG_SEND_TIMEOUT_MS,
  );
  const messageId = data && data.result && data.result.message_id ? data.result.message_id : 0;
  return { ok: !!(res.ok && data.ok !== false && messageId), messageId };
}

/** Any other Bot API method with the same deadline as sendMessage. Errors are swallowed by the caller. */
async function telegramMethod(token, method, body, fetchImpl, timeoutMs) {
  if (!token) return { ok: false };
  const { res, data } = await telegramCall(
    fetchImpl,
    'https://api.telegram.org/bot' + token + '/' + method,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    timeoutMs || TG_SEND_TIMEOUT_MS,
  );
  return { ok: !!(res.ok && data.ok !== false), description: data && data.description ? String(data.description).slice(0, 180) : '' };
}

function rememberCountry(state, accountId, country) {
  if (!country || !accountId) return state;
  let changed = false;
  const accounts = (state.accounts || []).map((a) => {
    if (!a || a.id !== accountId || a.country === country) return a;
    changed = true;
    return { ...a, country };
  });
  return changed ? { ...state, accounts } : state;
}

/** A quote from before modes: one live invoice, no testnet host in the url. */
function legacyLiveLink(quote) {
  if (!quote || quote.cryptoTestnet != null) return null;
  const bag = quote.cryptoLinks;
  if (bag && (bag.live || bag.testnet)) return null;
  if (!quote.invoiceId || !(quote.payUrl || quote.webUrl)) return null;
  const url = String(quote.payUrl || '') + ' ' + String(quote.webUrl || '');
  if (url.toLowerCase().indexOf('testnet') >= 0) return null;
  return {
    invoiceId: String(quote.invoiceId),
    payUrl: String(quote.payUrl || ''),
    webUrl: String(quote.webUrl || ''),
  };
}

/** Invoice already stored for this Crypto Pay mode. */
function cryptoLinkFor(quote, testnet) {
  const bag = quote && quote.cryptoLinks;
  const saved = bag && bag[testnet ? 'testnet' : 'live'];
  if (saved && (saved.payUrl || saved.webUrl)) {
    return {
      invoiceId: String(saved.invoiceId || ''),
      payUrl: String(saved.payUrl || ''),
      webUrl: String(saved.webUrl || ''),
    };
  }
  if (quote && quote.cryptoTestnet === testnet && (quote.payUrl || quote.webUrl)) {
    return {
      invoiceId: String(quote.invoiceId || ''),
      payUrl: String(quote.payUrl || ''),
      webUrl: String(quote.webUrl || ''),
    };
  }
  if (!testnet) return legacyLiveLink(quote);
  return null;
}

function quoteWithCryptoLink(row, testnet, link) {
  const key = testnet ? 'testnet' : 'live';
  const bag = { ...(row.cryptoLinks || {}) };
  if (!bag.live) {
    const legacy = legacyLiveLink(row);
    if (legacy) bag.live = legacy;
  }
  bag[key] = {
    invoiceId: String(link.invoiceId || ''),
    payUrl: String(link.payUrl || ''),
    webUrl: String(link.webUrl || ''),
  };
  return {
    ...row,
    invoiceId: bag[key].invoiceId,
    payUrl: bag[key].payUrl,
    webUrl: bag[key].webUrl,
    cryptoTestnet: testnet,
    cryptoLinks: bag,
  };
}

function cryptoLinkResult(row, link) {
  return {
    asset: row.asset,
    amount: row.payAmount,
    url: link.payUrl || link.webUrl,
    webUrl: link.webUrl || link.payUrl,
  };
}

/** Create or reuse the Crypto Pay link for the mode that is on. The token stays in the request header. */
async function ensureCryptoLink(store, purchaseId, fetchImpl) {
  const state = await store.read();
  const quote = (state.purchases || []).find((p) => p.id === purchaseId);
  if (!quote || quote.method !== 'crypto') return { error: 'bad_order' };
  if (state.settings.cryptoEnabled !== true) return { error: 'disabled' };
  const creds = cryptoPayCredentials(state.settings);
  if (!creds.ready) return { error: 'disabled' };
  const saved = cryptoLinkFor(quote, creds.testnet);
  if (saved && quote.cryptoTestnet === creds.testnet && String(quote.invoiceId || '') === saved.invoiceId) {
    return cryptoLinkResult(quote, saved);
  }
  if (saved) {
    return store.update((cur) => {
      const row = (cur.purchases || []).find((p) => p.id === purchaseId);
      if (!row) return { state: cur, result: { error: 'bad_order' } };
      const fresh = cryptoPayCredentials(cur.settings);
      if (!fresh.ready || fresh.testnet !== creds.testnet) return { state: cur, result: { error: 'disabled' } };
      const link = cryptoLinkFor(row, fresh.testnet);
      if (!link) return { state: cur, result: { error: 'down' } };
      const purchases = cur.purchases.map((p) => (p.id === purchaseId ? quoteWithCryptoLink(p, fresh.testnet, link) : p));
      return { state: { ...cur, purchases }, result: cryptoLinkResult(row, link) };
    });
  }
  const invoice = await createCryptoInvoice(fetchImpl, {
    testnet: creds.testnet,
    token: creds.token,
    asset: quote.asset,
    amount: quote.payAmount,
    payload: 'buy:' + quote.id,
    description: 'Подписка OMP',
  });
  if (!invoice) return { error: 'down' };
  const created = { invoiceId: invoice.invoiceId, payUrl: invoice.botUrl, webUrl: invoice.webUrl };
  return store.update((cur) => {
    const row = (cur.purchases || []).find((p) => p.id === purchaseId);
    if (!row) return { state: cur, result: { error: 'bad_order' } };
    const fresh = cryptoPayCredentials(cur.settings);
    if (!fresh.ready || fresh.testnet !== creds.testnet) return { state: cur, result: { error: 'disabled' } };
    const link = cryptoLinkFor(row, fresh.testnet) || created;
    const purchases = cur.purchases.map((p) => (p.id === purchaseId ? quoteWithCryptoLink(p, fresh.testnet, link) : p));
    return { state: { ...cur, purchases }, result: cryptoLinkResult(row, link) };
  });
}

/** Crypto Pay link for a donation. The token stays in the request header. */
async function ensureDonateCryptoLink(store, donationId, fetchImpl) {
  const state = await store.read();
  const quote = (state.donations || []).find((p) => p && p.id === donationId);
  if (!quote || quote.method !== 'crypto') return { error: 'bad_order' };
  if (!state.settings.donate || state.settings.donate.crypto !== true) return { error: 'disabled' };
  const payer = (state.accounts || []).find((a) => a && a.id === quote.accountId) || null;
  // The asset amount is already frozen on the row, so a later stale rate does not block the link.
  if (!cryptoDonateOpen(state.settings, payer)) return { error: 'disabled' };
  const creds = cryptoPayCredentials(state.settings);
  if (!creds.ready) return { error: 'disabled' };
  const issuedAt = Date.now();
  if (donateCryptoLinkLive(quote, issuedAt, creds.testnet)) {
    return { asset: quote.asset, amount: quote.payAmount, url: quote.payUrl || quote.webUrl, webUrl: quote.webUrl || quote.payUrl };
  }
  const invoice = await createCryptoInvoice(fetchImpl, {
    testnet: creds.testnet,
    token: creds.token,
    asset: quote.asset,
    amount: quote.payAmount,
    payload: 'don:' + quote.id,
    description: 'Донат OMP',
  });
  if (!invoice) return { error: 'down' };
  return store.update((cur) => {
    const fresh = cryptoPayCredentials(cur.settings);
    if (!fresh.ready || fresh.testnet !== creds.testnet) return { state: cur, result: { error: 'disabled' } };
    const row = (cur.donations || []).find((p) => p && p.id === donationId);
    if (!row) return { state: cur, result: { error: 'bad_order' } };
    const payerNow = (cur.accounts || []).find((a) => a && a.id === row.accountId) || null;
    if (!cryptoDonateOpen(cur.settings, payerNow)) return { state: cur, result: { error: 'disabled' } };
    if (donateCryptoLinkLive(row, issuedAt, fresh.testnet)) {
      return {
        state: cur,
        result: { asset: row.asset, amount: row.payAmount, url: row.payUrl || row.webUrl, webUrl: row.webUrl || row.payUrl },
      };
    }
    const next = rememberDonateInvoice(cur, donationId, invoice, issuedAt, fresh.testnet);
    const saved = (next.donations || []).find((p) => p && p.id === donationId) || row;
    return {
      state: next,
      result: {
        asset: saved.asset,
        amount: saved.payAmount,
        url: saved.payUrl || invoice.botUrl || invoice.webUrl,
        webUrl: saved.webUrl || invoice.webUrl || invoice.botUrl,
      },
    };
  });
}

async function applyCopy(store, spec, built) {
  const repo = botCopyRepoFor(store);
  const fallback = { text: built.text, inline: built.inline, parseMode: built.parseMode, media: null, used: 'code' };
  if (!repo || !spec || !spec.id) return fallback;
  try {
    return await repo.apply(spec, built);
  } catch (e) {
    // A copy lookup outage must not drop the notice: send the in-code text.
    return fallback;
  }
}

/** Fill the recipient's subscription state and stored language into an outgoing copy spec. */
function copyFor(state, telegramId, spec) {
  const acc = accountByTelegram(state, telegramId);
  const rec = acc ? copyRecipient(state, acc.id, Date.now()) : { state: '', lang: '' };
  return { ...spec, state: rec.state, lang: rec.lang };
}

async function sendCopied(store, token, chatId, text, fetchImpl, opts) {
  const o = opts || {};
  const applied = await applyCopy(store, o.copy, { text, inline: o.inline, parseMode: o.parseMode });
  return telegramSend(token, chatId, applied.text, fetchImpl, {
    keyboard: o.keyboard,
    inline: applied.inline,
    parseMode: applied.parseMode,
    timeoutMs: o.timeoutMs,
    media: applied.media,
  });
}

/** A bot row that is a Stars invoice or a Crypto Pay link. Other rows stay on telegramSend. */
async function sendBotRow(token, row, net, timeoutMs, store) {
  if (row && row.invoice) {
    const applied = await applyCopy(store, row.copy, { text: row.text || '', parseMode: row.parseMode });
    if (applied.used === 'template') {
      // The invoice description is plain text: markup goes away, entities come back, in that order (plainText).
      const plain = plainText(applied.text || '').slice(0, 255);
      const invoice = { ...row.invoice };
      if (plain) invoice.description = plain;
      return telegramMethod(token, 'sendInvoice', invoice, net, timeoutMs);
    }
    return telegramMethod(token, 'sendInvoice', row.invoice, net, timeoutMs);
  }
  const rowLang = row && row.copy ? row.copy.lang || '' : '';
  const failCopy = { id: 'pay.invoice_failed', vars: {}, state: '', lang: rowLang };
  const failText = copyText('pay.invoice_failed', rowLang);
  if (row && row.cryptoIssue && row.cryptoIssue.donationId && store) {
    const issued = await ensureDonateCryptoLink(store, row.cryptoIssue.donationId, net);
    const webUrl = issued && (issued.webUrl || issued.url);
    const botUrl = issued && issued.url;
    const buttons = [];
    if (webUrl) buttons.push([{ text: str('btn.pay_site', rowLang), url: webUrl }]);
    if (botUrl && botUrl !== webUrl) buttons.push([{ text: str('btn.pay_crypto_bot', rowLang), url: botUrl }]);
    const text = webUrl ? row.text : failText;
    const inline = buttons.length ? { inline_keyboard: buttons } : undefined;
    return sendCopied(store, token, row.chatId, text, net, {
      keyboard: row.keyboard,
      inline,
      parseMode: row.parseMode,
      timeoutMs,
      copy: webUrl ? row.copy : failCopy,
    });
  }
  if (row && row.cryptoIssue && store) {
    const issued = await ensureCryptoLink(store, row.cryptoIssue.purchaseId, net);
    const webUrl = issued && (issued.webUrl || issued.url);
    const botUrl = issued && issued.url;
    const buttons = [];
    if (webUrl) buttons.push([{ text: str('btn.pay_site', rowLang), url: webUrl }]);
    if (botUrl && botUrl !== webUrl) buttons.push([{ text: str('btn.pay_crypto_bot', rowLang), url: botUrl }]);
    const text = webUrl ? row.text : failText;
    const inline = buttons.length ? { inline_keyboard: buttons } : undefined;
    return sendCopied(store, token, row.chatId, text, net, {
      keyboard: row.keyboard,
      inline,
      parseMode: row.parseMode,
      timeoutMs,
      copy: webUrl ? row.copy : failCopy,
    });
  }
  return sendCopied(store, token, row.chatId, row.text, net, {
    keyboard: row.keyboard,
    inline: row.inline,
    parseMode: row.parseMode,
    timeoutMs,
    copy: row.copy,
  });
}

/** Account behind a payment label (buy:/sub:/dev:/new:), '' when unknown. */
function telegramOfPayment(state, row) {
  const accountId = (row && row.accountId) || '';
  return accountId ? telegramOf(state, accountId) : '';
}

/**
 * BILLING_LEGACY_TOKENS: old opaque tokens (apps before PR-5) are accepted unless this is 0 / false /
 * off / no. Off: those tokens get 401 legacy_disabled and /v1/activate without tokens: "pair" is
 * refused; /v1/token/upgrade still works so a late phone can move over.
 */
export function legacyTokensEnabled(env) {
  const raw = String((env && env.BILLING_LEGACY_TOKENS) || '')
    .trim()
    .toLowerCase();
  return !(raw === '0' || raw === 'false' || raw === 'off' || raw === 'no');
}

/** `/health`: process up, plus bot polling without secrets (seconds since the last good getUpdates, null if none yet). */
export function healthPayload(now, extra) {
  const poll = botPollSnapshot(now);
  const x = extra || {};
  const out = {
    ok: true,
    botPollEnabled: !!poll.enabled,
    botPollOkAgoSec: poll.enabled && poll.lastOkAt ? Math.max(0, Math.floor(((now || Date.now()) - poll.lastOkAt) / 1000)) : null,
  };
  // Postgres dumps (only when BILLING_PG_BACKUP_DIR is set): pgBackupOk is false when the newest dump is
  // stale for the configured schedule, or the last pg_dump attempt failed (even if an older dump is still fresh).
  if (x.backup && x.backup.enabled) {
    out.pgBackupOk = !x.backup.stale && !x.backup.lastError;
    out.pgBackupAgoSec = x.backup.ageSec;
  }
  // «Мониторинг» on this instance, for the external watchdog: seconds since the last full run (null before the first).
  if (x.monitor) {
    const now2 = now || Date.now();
    out.monitorScheduled = !!x.monitor.scheduled;
    out.monitorAgoSec = x.monitor.lastRunAt ? Math.max(0, Math.floor((now2 - x.monitor.lastRunAt) / 1000)) : null;
    // seconds since the schedule started here, so a first run that never finishes is visible too
    out.monitorScheduledAgoSec = x.monitor.scheduled && x.monitor.scheduledAt ? Math.max(0, Math.floor((now2 - x.monitor.scheduledAt) / 1000)) : null;
    out.monitorIntervalMin = Number(x.monitor.intervalMin) || null;
  }
  if (x.readOnly) out.readOnly = true;
  return out;
}

/** POST routes that keep working in BILLING_READONLY mode (search/torrent read; admin Telegram login is in-memory). */
const READ_ONLY_POSTS = new Set(['/v1/search', '/v1/torrent', '/v1/seed-check', '/admin/login/telegram']);

/** An admin settings form with a backupEveryHours / backupKeepDays value outside the allowed range. */
function badBackupSetting(body) {
  const set = (v) => v !== undefined && v !== '';
  return (set(body.backupEveryHours) && !validBackupEveryHours(body.backupEveryHours)) || (set(body.backupKeepDays) && !validBackupKeepDays(body.backupKeepDays));
}

/** An admin settings form with dhtPerMinute outside 0-1000. Empty means "leave it". */
function badDhtSetting(body) {
  return body.dhtPerMinute !== undefined && body.dhtPerMinute !== '' && !validDhtPerMinute(body.dhtPerMinute);
}

/**
 * BILLING_LINK_CLEAR_REQUIRE_TOKEN=1: /v1/link/clear without a subscription token is refused.
 * Off by default because the current app sends only X-Device-Id there (and a Telegram-only phone has no token).
 */
export function linkClearRequiresToken(env) {
  const raw = String((env && env.BILLING_LINK_CLEAR_REQUIRE_TOKEN) || '')
    .trim()
    .toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'on' || raw === 'yes';
}

function bearer(req) {
  return String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
}

function isQuiet(body) {
  const v = body && body.quiet;
  return v === true || v === 1 || v === '1' || v === 'true';
}

async function notifyAdmins(state, messages, fetchImpl) {
  const token = state && state.settings && state.settings.botToken;
  const rows = messages || [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      await telegramSend(token, row.chatId, row.text, fetchImpl, { keyboard: row.keyboard });
    } catch (e) {
      /* one admin chat can fail */
    }
  }
}

/**
 * The «Мониторинг» runner of this process (src/monitor.mjs). Alerts go out with the billing bot, sendMessage only.
 * null without a Postgres pool (store.query) or in read-only mode.
 */
export function monitorFor(store, opts) {
  const o = opts || {};
  if (!store || typeof store.query !== 'function' || o.readOnly) return null;
  return createMonitor({
    store,
    env: o.env || process.env,
    backups: o.backups || null,
    net: o.net,
    getSettings: async () => (await store.read()).settings,
    // `settings` is the monitor's last good read, so an alert about a Postgres outage still has a token.
    send: async (chatId, text, settings) => {
      const env = o.env || process.env;
      const token = (settings && settings.botToken) || String(env.BILLING_BOT_TOKEN || '').trim();
      if (!token) return false;
      const r = await telegramSend(token, chatId, text, o.net || fetch);
      return r.ok;
    },
  });
}

function paymentWho(state, result) {
  const subId = result && result.subscriptionId;
  if (!subId) return '';
  const sub = (state.subscriptions || []).find((s) => s.id === subId);
  if (!sub) return '';
  const acc = (state.accounts || []).find((a) => a.id === sub.accountId);
  if (!acc) return '';
  return acc.telegramId || acc.email || acc.id || '';
}

/** Why a bound code has no search access: `device_limit` when only the lapsed extra slot is missing, else `expired`. */
/**
 * 403 reason for a device without access. Over the limit: `extra_expired` when only a lapsed or unpaid extra slot
 * is missing (apps with the token pair), `device_limit` otherwise and always for legacy tokens (older apps).
 */
function denyReason(state, row, now, legacy) {
  const sub = row ? state.subscriptions.find((s) => s.id === row.subscriptionId) : null;
  if (sub && subAccess(state, sub, now).access && !codeWithinLimit(state, sub, row, now)) {
    return legacy ? 'device_limit' : overLimitReason(state, sub, row, now);
  }
  return 'expired';
}

/** The panel's destructive buttons send confirm=yes after the admin confirmed in the UI. */
function confirmed(body) {
  const v = body && body.confirm;
  return v === true || v === 'yes' || v === '1' || v === 1 || v === 'true';
}

function settleMoney(state, notice) {
  if (String(notice && notice.label || '').indexOf('don:') === 0) return applyDonation(state, notice);
  return applyPayment(state, notice);
}

async function finishDonate(state, applied, fetchImpl, store) {
  if (!applied || applied.kind !== 'donate' || applied.duplicate) return;
  publishAdmin({ type: applied.error ? 'error' : 'payment' });
  if (applied.error) return;
  const chat = applied.accountId ? telegramOf(state, applied.accountId) : '';
  const rec = copyRecipient(state, applied.accountId, Date.now());
  const thanks = donateThanksText(state.settings);
  // A donor gets the default thanks in their language only while the admin has not customized the text.
  const text = applied.pending
    ? copyText('donate.pending', rec.lang)
    : thanks === str('don.thanks_default', '')
      ? str('don.thanks_default', rec.lang)
      : thanks;
  const amount = applied.donation && applied.donation.amountRub ? String(applied.donation.amountRub) + ' ₽' : '';
  if (chat) {
    try {
      const donor = (state.accounts || []).find((a) => a && a.id === applied.accountId) || null;
      await sendCopied(store, state.settings.botToken, chat, text, fetchImpl, {
        keyboard: mainKeyboard(rec.lang),
        copy: {
          id: applied.pending ? 'donate.pending' : 'donate.thanks',
          vars: { amount, name: donateDisplayName(donor) },
          state: rec.state,
          lang: rec.lang,
        },
      });
    } catch (e) {
      /* the donation is stored either way */
    }
  }
  if (!applied.pending) {
    const note = donateNoticeText(state.settings, applied.donation);
    if (note && adminNotifyEnabled(state.settings)) {
      try {
        await notifyAdmins(state, adminBroadcast(state.settings, note), fetchImpl);
      } catch (e) {
        /* the donation is stored either way */
      }
    }
  }
}

/**
 * Send claimed referral notices. A saved bot-reply template (referral.referrer / referral.friend)
 * replaces the in-code text for day grants; without a template, or for a balance-only grant, the
 * plain text goes out. Returns the restore entries of the sends Telegram did not take.
 */
async function sendReferralNotices(store, token, messages, fetchImpl) {
  const list = messages || [];
  const failed = [];
  if (!list.length || !token) return failed;
  let repo = null;
  let custom = false;
  try {
    repo = botCopyRepoFor(store);
    custom = repo ? await repo.anyCustom(['referral.referrer', 'referral.friend']) : false;
  } catch (e) {
    custom = false;
  }
  const state = custom ? await store.read() : null;
  for (let i = 0; i < list.length; i++) {
    const msg = list[i];
    let text = msg.text;
    let opts = {};
    const totalDays = (Number(msg.days) || 0) + (Number(msg.retention) || 0);
    if (custom && repo && msg.accountId && totalDays > 0) {
      try {
        const acc = (state.accounts || []).find((a) => a && a.id === msg.accountId);
        if (acc && acc.telegramId) {
          const sub = subscriptionView(state, acc.id, Date.now());
          const rec = copyRecipient(state, acc.id, Date.now());
          const id = msg.role === 'friend' ? 'referral.friend' : 'referral.referrer';
          // The interpolated words follow the language of the SELECTED template, not the recipient:
          // strict pickVariant gives an EN recipient the RU default template when no EN variant is
          // saved, so {days} must decline in RU to stay consistent with that template body.
          const picked = await repo.lookup(id, rec.state, rec.lang);
          const tplLang = picked ? normalizeLang(picked.lang) : rec.lang;
          const applied = await repo.apply(
            {
              id,
              state: rec.state,
              lang: rec.lang,
              vars: {
                days: daysText(totalDays, tplLang),
                expires_at: sub && sub.paidUntil ? mskDateTime(sub.paidUntil, tplLang) : '',
                name: telegramDisplay(acc),
                ref_link: referralCodeFor(acc.id),
              },
            },
            { text: msg.text },
          );
          if (applied.used === 'template' && applied.text) {
            text = applied.text;
            // A saved template must not hide the ruble award: keep the balance line after it.
            if (Number(msg.credit) > 0) text += '\n' + str('ref.credit', tplLang, { n: Math.floor(Number(msg.credit)) });
            opts = { parseMode: applied.parseMode, inline: applied.inline, keyboard: mainKeyboard(rec.lang), media: applied.media };
          }
        }
      } catch (e) {
        /* the plain text still goes out */
      }
    }
    let ok = false;
    try {
      const out = await telegramSend(token, msg.chatId, text, fetchImpl, opts);
      ok = !!(out && out.ok);
    } catch (e) {
      ok = false;
    }
    if (!ok && msg.restore) failed.push.apply(failed, msg.restore);
  }
  return failed;
}

/** Claim the pending referral notices (only with a bot token) and send them once. */
async function flushReferralNotices(store, fetchImpl) {
  const peek = await store.read();
  if (!peek || !peek.settings || !peek.settings.botToken) return;
  if (!(peek.referralJournal || []).some((row) => row && (row.noticePending || row.friendNoticePending))) return;
  const claimed = await store.update((cur) => {
    const notes = claimReferralNotices(cur);
    return { state: notes.state, result: { messages: notes.messages, token: (cur.settings && cur.settings.botToken) || '' } };
  });
  const failed = await sendReferralNotices(store, claimed.token, claimed.messages || [], fetchImpl);
  if (failed.length) await store.update((state) => ({ state: restoreReferralNotices(state, failed) }));
}

/**
 * A Stars charge that arrived but could not be applied (error amount, e.g. the one-time referral
 * discount was already used) is returned at once. The row then reads refunded, so a retry of the
 * same charge is a duplicate and the admin button does not offer it again.
 */
async function refundRejectedStars(store, state, token, charge, fetchImpl) {
  const operationId = 'stars:' + charge;
  const payment = (state.payments || []).find((p) => p && p.operationId === operationId);
  const account = payment ? (state.accounts || []).find((a) => a && a.id === payment.accountId) : null;
  if (!payment || payment.error !== 'amount' || !account || !account.telegramId) return;
  let sent;
  try {
    sent = await telegramMethod(token, 'refundStarPayment', { user_id: Number(account.telegramId), telegram_payment_charge_id: charge }, fetchImpl);
  } catch (e) {
    return;
  }
  const already = /already refunded|CHARGE_ALREADY_REFUNDED/i.test((sent && sent.description) || '');
  if (!sent.ok && !already) return;
  const id = randomId();
  await store.update((cur) => ({
    state: logAudit(
      {
        ...cur,
        payments: cur.payments.map((p) => (p.operationId === operationId ? { ...p, error: 'refunded', refundedAt: Date.now() } : p)),
      },
      { id, action: 'stars_refund', detail: operationId + ': платёж не применён, звёзды возвращены', now: Date.now(), actor: { kind: 'system', id: '', label: 'бот' } },
    ),
  }));
  publishAdmin({ type: 'audit', action: 'stars_refund', id });
}

function tellPayment(state, result, fetchImpl, store) {
  const accountId = result.subscriptionId
    ? (state.subscriptions.find((s) => s.id === result.subscriptionId) || {}).accountId
    : '';
  const chat = telegramOf(state, accountId);
  if (!chat) return Promise.resolve();
  const rec = copyRecipient(state, accountId, Date.now());
  const msg = paymentUserMessage(state, result, rec.lang);
  if (!msg) return Promise.resolve();
  const copy = msg.copy ? { ...msg.copy, state: rec.state, lang: rec.lang } : undefined;
  return sendCopied(store, state.settings.botToken, chat, msg.text, fetchImpl, {
    parseMode: msg.parseMode,
    inline: msg.inline,
    keyboard: msg.keyboard,
    copy,
  });
}

export function createApp(file, fetchImpl, opts) {
  const net = fetchImpl || fetch;
  const env = (opts && opts.env) || process.env;
  const activateLimit = createActivateLimiter(activateLimitConfig(env));
  // A linked phone asks once at start and when the account screen opens. Per IP and per device.
  const claimLimit = createActivateLimiter(claimLimitConfig(env));
  const strictLinkClear = linkClearRequiresToken(env);
  // Refresh and upgrade are cheap to call but should not be hammered from one address.
  const tokenLimit = createActivateLimiter(tokenLimitConfig(env));
  // Public banner list. Not a secret: released apps call it with no token and must still get ads.
  // A tight loop from one IP is refused. 0 turns the limit off.
  const adsLimit = adsConfigLimitConfig(env);
  const adsConfigRate = adsLimit.ipMax > 0 ? createRateLimit(adsLimit.ipMax, adsLimit.windowMs) : null;
  // Public login endpoints: a poll is a read, only a confirmed token writes. A flood gets 429 before the store.
  const loginStatusRate = createRateLimit(120, 60 * 1000);
  const loginOnceRate = createRateLimit(10, 60 * 1000);
  const loginPasswordRate = createRateLimit(6, 10 * 60 * 1000);
  const legacyOn = legacyTokensEnabled(env);
  const readOnly = !!(opts && opts.readOnly);
  const store = readOnly ? readOnlyStore(toStore(file)) : toStore(file);
  const cacheRepo = typeof store.query === 'function' ? createCacheRepo((sql, params) => store.query(sql, params)) : null;
  const watchRepo = typeof store.query === 'function' ? createWatchRepo(store) : null;
  const watchRate = createRateLimit(30, 10 * 60 * 1000);
  const cacheNodeRate = createRateLimit(60, 60 * 1000);
  const cacheSourceRate = createRateLimit(30, 60 * 1000);
  const cacheInterestRate = createRateLimit(30, 60 * 1000);
  // Minute counters survive a restart when the store has the DHT tables. Memory-only stores keep the process map.
  bindDhtStats(store.dht || null);
  // Per device, settings.dhtPerMinute (default 30) per minute. Rebuilt when the saved cap changes.
  let dhtRate = null;
  let dhtRateMax = -1;
  function dhtLimiter(max) {
    if (!(max > 0)) {
      dhtRate = null;
      dhtRateMax = 0;
      return null;
    }
    if (!dhtRate || dhtRateMax !== max) {
      dhtRate = createRateLimit(max, DHT_WINDOW_MS);
      dhtRateMax = max;
    }
    return dhtRate;
  }
  // «Проверить DHT» on the admin tab. Separate from the per-device cap. Six presses a minute.
  const dhtProbeRate = createRateLimit(6, DHT_WINDOW_MS);
  // Shared by every device: the scrapes leave from this host's address.
  const seedRate = createRateLimit(SEED_DEVICE_MAX, SEED_DEVICE_WINDOW_MS);
  const seedGate = (opts && opts.seedGate) || createTrackerGate();
  const seedTransport = (opts && opts.seedTransport) || defaultSeedTransport();
  const seedCache = (opts && opts.seedCache) || (typeof store.query === 'function' ? createPgSeedCache(store) : createMemorySeedCache());
  const playback = (opts && opts.playback) || (typeof store.query === 'function' ? createPlaybackStore(store) : null);
  const syncDb =
    (opts && opts.syncDb) ||
    (typeof store.query === 'function' ? createSyncStore(store.query.bind(store), typeof store.withClient === 'function' ? store.withClient.bind(store) : null) : null);
  const syncV2Db = (opts && opts.syncV2Db) || (typeof store.withClient === 'function' ? createSyncV2Store(store) : null);
  const presenceDb = createPresenceStore();
  const authorizeSync = async (token, device) => {
    if (!token) return { status: 401, error: 'bad_token' };
    const state = await store.read();
    const caller = await deviceCaller(state, token, device, Date.now());
    if (!caller || caller.error) return { status: 401, error: (caller && caller.error) || 'bad_token' };
    const sub = state.subscriptions.find((s) => s.id === caller.code.subscriptionId);
    const accountId = sub && sub.accountId ? String(sub.accountId) : '';
    if (!accountId) return { status: 404, error: 'not_linked' };
    const view = subscriptionView(state, accountId, Date.now());
    if (!maySync(state.settings, !!(view && view.active))) return { status: 403, error: 'subscribers_only' };
    return { accountId };
  };
  const syncSocket = !readOnly && syncDb && syncV2Db && typeof syncV2Db.onChanges === 'function' ? createSyncSocket({
    authorize: async (token, device) => {
      const access = await authorizeSync(token, device);
      if (access.error) throw Object.assign(new Error(access.error), { code: access.error });
      return { accountId: access.accountId };
    },
    seen: async (accountId, device, at) => {
      if (syncDb.seen) await syncDb.seen(accountId, device, at);
    },
    pull: (accountId, since, limit) => syncV2Db.pull(accountId, since, limit),
    mutate: (accountId, device, records, at) => syncV2Db.mutate(accountId, device, records, at),
    onChanges: (listener) => syncV2Db.onChanges(listener),
    presence: presenceDb,
  }) : null;
  const progressRate = createRateLimit(40, 60 * 1000);
  // Crypto Pay invoices. Ten creates per device per 10 minutes.
  const cryptoPayRate = createRateLimit(10, 10 * 60 * 1000);
  const thanksRate = createRateLimit(60, 10 * 60 * 1000);
  const seedCacheRead = readOnly ? { get: (hashes) => seedCache.get(hashes), touch: async () => {}, save: async () => {} } : seedCache;
  // One DHT lookup shape shared by the endpoint and the background refresh. Null when the sidecar is off.
  const seedDht = (cfg) =>
    cfg.enabled
      ? async (hash) => {
        const found = await queryDhtPeers(cfg, hash, net);
        if (found.status !== 200 || !found.body) return 0;
        return {
          peers: found.body.peers,
          seedsEstimate: found.body.seedsEstimate,
          peerEstimate: found.body.peerEstimate,
          estimate: found.body.estimate === true,
        };
      }
      : null;
  // bitmagnet counts for the hashes a scrape cannot measure (the tracker-less magnets). Same admin
  // switch and URL as the Torznab search; both are re-read per request, while the source and its
  // 60s answer cache are rebuilt only when the URL changes. Estimates go into the answer only -
  // never into seed_probes or the background refresh, which stays tracker-verified.
  let bitmagnetUrl = '';
  let seedBitmagnet = null;
  const bitmagnetFor = (settings) => {
    if (opts && opts.seedBitmagnet) return opts.seedBitmagnet;
    const url = sourceEnabled(settings, 'bitmagnet') ? String((settings && settings.bitmagnetUrl) || '').trim() : '';
    if (url !== bitmagnetUrl) {
      bitmagnetUrl = url;
      seedBitmagnet = url ? createBitmagnetCountsCache(createBitmagnetSource({ baseUrl: url, fetchImpl: net })) : null;
    }
    return seedBitmagnet;
  };
  // Crowd swarm reports (phase 3): devices send the counts TorrServer shows them while playing or
  // preloading, along the watch-signals path (additive `swarm` field). PG only - the seed_crowd
  // table lives outside the state snapshot and outside seed_probes, so the refresh never sees it.
  // The seed-check read goes through the same 60 s answer cache as bitmagnet: one aggregate query
  // per hash per minute, concurrent callers share the pending batch. Estimates stay response-only.
  const crowdRepo = typeof store.query === 'function' ? createCrowdRepo(store) : null;
  const seedCrowdCounts = crowdRepo ? createBitmagnetCountsCache(crowdRepo, { ttlMs: CROWD_CACHE_TTL_MS }) : null;
  // Popular hashes stay fresh without a device asking: one re-scrape a minute through the same gate
  // and transport. PG only, never read-only, and only the startup block opts in (test apps do not schedule).
  // The timers are unref'ed and the gate is shared, so nothing else holds the process or the tracker budget.
  if (opts && opts.seedRefresh === true && !readOnly && typeof store.query === 'function') {
    startSeedRefresh({
      list: async (now) => (await listPopularSeedProbes((sql, params) => store.query(sql, params), now, 1))[0] || null,
      // force: the row is past half its TTL but still cache-fresh for the endpoint; the refresh re-scrapes it
      check: (item) => runSeedCheck({
        items: [item],
        cache: seedCache,
        gate: seedGate,
        transport: seedTransport,
        dht: seedDht(dhtConfig(env)),
        force: true,
      }),
    });
  }
  const reg = store.registry;
  const backups = (opts && opts.pgBackups) || null;
  // «Мониторинг»: the scheduled runner when the server passes it, else one for «Проверить сейчас» only.
  const monitor = opts && opts.monitor !== undefined ? opts.monitor : monitorFor(store, { env, backups, net, readOnly });
  // The full changelog for the «Изменения» tab: GitHub main, cached; one source per app.
  const changelog = (opts && opts.changelog) || createChangelogSource({ net });
  // Pending admin login tokens stay in memory during cutover (same as session cookies).
  const adminAuth =
    (opts && opts.adminAuthMem) ||
    (readOnly ? createAdminAuthMemory({ consumedPath: adminAuthConsumedPath(env) }) : null);
  let secretValue = '';
  const secret = async () => secretValue || (secretValue = await reg.tokenSecret(env));
  const envSecret = String(env.BILLING_TOKEN_SECRET || '');
  if (envSecret && envSecret.length < 32) {
    process.stderr.write('BILLING_TOKEN_SECRET is shorter than 32 characters and is ignored; the key in the database signs tokens\n');
  }

  /**
   * The device behind a bearer token: an access token (checked against the registry row) or a
   * legacy opaque token from an app before PR-5. `{ error, status: 401 }` for a bad access token;
   * null for an unknown legacy token (the old 403 behaviour stays).
   */
  async function deviceCaller(state, token, deviceId, now) {
    const device = String(deviceId || '');
    if (isAccessToken(token)) {
      const v = await reg.verifyAccess(await secret(), token, device, now);
      if (v.error) return { error: v.error, status: 401 };
      const code = state.codes.find((c) => c.id === v.row.code_id && !c.revoked && c.deviceId === device);
      if (!code) return { error: 'revoked', status: 401 };
      return { code, rowId: v.row.id };
    }
    if (!legacyOn) return { error: 'legacy_disabled', status: 401 };
    const code = sessionForDevice(state, { token, deviceId: device, now });
    if (!code) return null;
    // A binding revoked in the registry (admin, clone) no longer works with the old token either.
    const row = await reg.activeRowForCode(code.id);
    if (!row || row.device_id !== device) return null;
    return { code, rowId: row.id, legacy: true };
  }

  /** lastSeen / truncated IP on the registry row: one small UPDATE at most every 10 minutes, never fails the request. */
  async function noteSeen(rowId, ip, force) {
    if (!rowId) return;
    try {
      await reg.touchRow(rowId, { ip, now: Date.now(), force: !!force });
    } catch (e) {
      /* lastSeen is best effort */
    }
  }

  /** Device name the phone sends on activate / refresh / upgrade («Xiaomi 2201117TY»), sanitized. Best effort. */
  async function noteName(rowId, raw) {
    if (!rowId || raw === undefined) return;
    try {
      await reg.setDeviceName(rowId, raw);
    } catch (e) {
      /* the name is cosmetic */
    }
  }

  /** Ad images no banner uses any more (older than a day): best effort after a banner save or removal. */
  async function gcImages() {
    if (!store.ads) return;
    try {
      await store.ads.gcImages(usedImageIds((await store.read()).settings), Date.now());
    } catch (e) {
      /* a stale image costs only disk */
    }
  }

  /** A rotated refresh token came back: journal and feed only, no unbind and no message to the user. */
  async function markClone(row) {
    try {
      await store.update((state) => cloneMark(state, { codeId: row.code_id, now: Date.now() }));
    } catch (e) {
      process.stderr.write('token clone mark failed\n');
    }
  }

  function paidUntilOf(state, row) {
    const sub = row ? state.subscriptions.find((s) => s.id === row.subscription_id) : null;
    return sub ? sub.paidUntil : 0;
  }

  /**
   * Admin probe. Calls the sidecar with DHT_PROBE_INFOHASH (forty zeros, not a user torrent).
   * The hash is not written to the error table or the dht log line. A failed probe is reason «проверка».
   */
  async function runDhtProbe(admin) {
    await readyDhtStats();
    const key = String((admin && admin.id) || 'admin').slice(0, 80);
    if (!dhtProbeRate.allow(key)) {
      return { http: 429, body: { ok: false, status: 429, peers: 0, ms: 0, error: 'rate', reason: 'probe_rate' } };
    }
    const started = Date.now();
    const cfg = dhtConfig(env);
    let status = 503;
    let peers = 0;
    let reason = 'disabled';
    try {
      if (!cfg.enabled) {
        status = 503;
        reason = 'disabled';
      } else {
        const out = await queryDhtPeers(cfg, DHT_PROBE_INFOHASH, net);
        status = out && out.status ? out.status : 502;
        peers = out && out.body && typeof out.body.peers === 'number' ? out.body.peers : 0;
        reason = status === 200 ? 'ok' : (out && out.upstream) || 'down';
      }
    } catch (e) {
      status = 502;
      peers = 0;
      reason = 'down';
    }
    const ms = Date.now() - started;
    process.stderr.write(formatDhtLog(status, ms, ''));
    noteDhtRequest({ status, ms, peers, reason: status === 200 ? '' : 'probe' });
    return {
      http: 200,
      body: { ok: status === 200, status, peers, ms, error: status === 200 ? '' : 'проверка', reason },
    };
  }

  const app = async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const path = url.pathname;
    try {
      if (path === '/admin' || path.indexOf('/admin/') === 0) {
        res.setHeader('cache-control', 'no-store');
        res.setHeader(
          'content-security-policy',
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
        );
      }
      // Phone calls are native HTTP. The admin SPA is same-origin.
      // OPTIONS answers 204 with Allow only, so other sites cannot use a browser
      // to call bearer or cookie routes.
      if (req.method === 'OPTIONS') {
        if (path === '/v1/watch-signals' || path === '/v1/watch-best') {
          res.writeHead(204, {
            allow: 'GET, POST, OPTIONS',
            'access-control-allow-origin': '*',
            'access-control-allow-headers': 'authorization, x-device-id, content-type',
            'access-control-allow-methods': 'GET, POST, OPTIONS',
          });
          return res.end();
        }
        // webOS reads and crash reports. Every other preflight stays closed.
        if (isBrowserRead(path)) {
          const headers = browserReadCors(path);
          headers.allow = headers['access-control-allow-methods'];
          res.writeHead(204, headers);
          return res.end();
        }
        res.writeHead(204, { allow: 'GET, HEAD, POST, OPTIONS' });
        return res.end();
      }
      if (req.method === 'HEAD') {
        res.headOnly = true;
        req.method = 'GET';
      }
      // successURL / a cancelled checkout can only land here. No read, no write, no entitlement.
      if (path === '/v1/yoomoney/return' && (req.method === 'GET' || req.method === 'POST')) {
        if (req.method === 'POST') await readBody(req);
        return send(res, 200, YOOMONEY_RETURN, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      }
      if (req.method === 'GET' && path === '/health') {
        const settings = backups ? (await store.read()).settings : null;
        return json(res, 200, healthPayload(Date.now(), { backup: backups ? backups.status(settings) : null, readOnly, monitor: monitor && monitor.health ? monitor.health() : null }));
      }
      if (
        await handleDesk({
          req,
          res,
          path,
          url,
          store,
          json,
          send,
          net,
          env,
          adminOf,
          deviceCaller,
          // account deletion salts its pseudonyms with the same secret the tokens use (accountPurge.mjs)
          tokenSecret: secret,
          noteSeen,
          readOnly,
          readBody,
          clientIp,
          audit: (action, detail, who) => audit(file, action, detail, who),
          copyRepo: botCopyRepoFor(store),
          sendUser: async (chatId, applied) => {
            const cur = await store.read();
            const acc = (cur.accounts || []).find((a) => a && String(a.telegramId) === String(chatId)) || null;
            const lang = normalizeLang(acc && acc.lang);
            // the caller has to know whether Telegram took the letter: a rejected send is not a delivered one
            return telegramSend(cur.settings.botToken, chatId, applied.text, net, {
              parseMode: applied.parseMode,
              inline: applied.inline,
              keyboard: mainKeyboard(lang),
              media: applied.media,
            });
          },
          notifyAdmins: async (state, messages) => {
            const rows = typeof messages === 'string' ? adminBroadcast(state.settings, messages) : messages || [];
            let ok = 0;
            const token = state && state.settings && state.settings.botToken;
            for (let i = 0; i < rows.length; i++) {
              try {
                const sent = await telegramSend(token, rows[i].chatId, rows[i].text, net, { keyboard: rows[i].keyboard, inline: rows[i].inline });
                if (sent && sent.ok) ok += 1;
              } catch (e) {
                /* one chat can fail */
              }
            }
            return ok;
          },
        })
      ) {
        return;
      }
      if (readOnly && req.method === 'POST' && !READ_ONLY_POSTS.has(path)) {
        // Cutover: nothing may be written. YooMoney retries a notification that did not get 200.
        // Search and torrent only read, so the apps keep playing; a write that slips through is refused by the store.
        res.setHeader('retry-after', '600');
        if (path === '/v1/yoomoney' || path === '/v1/crypto-pay') return send(res, 503, 'read only');
        return json(res, 503, { error: 'read_only' });
      }
      if (isBotCopyPath(path)) {
        await routeBotCopy(req, res, {
          path,
          url,
          req,
          store,
          repo: botCopyRepoFor(store),
          json,
          readBody,
          adminOf,
          telegramSend: (token, chatId, text, opts) => telegramSend(token, chatId, text, net, opts),
        });
        return;
      }
      if (isCachePath(path)) {
        await routeCache(req, res, {
          path,
          url,
          res,
          store,
          repo: cacheRepo,
          json,
          readBody,
          adminOf,
          deviceCaller,
          audit: (action, detail) => audit(file, action, detail, adminOf(req)),
          nodeRate: cacheNodeRate,
          sourceRate: cacheSourceRate,
          interestRate: cacheInterestRate,
        });
        return;
      }
      if (req.method === 'GET' && path === '/v1/ads-config') {
        // Public, no secrets: the switches and the live banners. Cached 5 minutes by the app and by Cloudflare.
        // Rate-limited per IP. No device token: apps already released (0.20.8) call this with none, and must still get ads.
        if (adsConfigRate && !adsConfigRate.allow(clientIp(req))) {
          const wait = String(adsConfigRate.retryAfter(clientIp(req)) || Math.ceil(adsLimit.windowMs / 1000));
          return send(res, 429, JSON.stringify({ error: 'rate' }), adsCors({
            'content-type': 'application/json; charset=utf-8',
            'retry-after': wait,
          }));
        }
        const body = JSON.stringify(publicAdsConfig((await store.read()).settings, Date.now()));
        const etag = etagOf(body);
        const headers = adsCors({
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=' + AD_CONFIG_TTL_SEC,
          etag,
        });
        if (etagMatches(req.headers['if-none-match'], etag)) {
          res.writeHead(304, adsCors({ 'cache-control': headers['cache-control'], etag }));
          return res.end();
        }
        return send(res, 200, body, headers);
      }
      if (req.method === 'GET' && path.indexOf('/v1/ads/img/') === 0) {
        const id = path.slice('/v1/ads/img/'.length);
        const img = isAdImageId(id) && store.ads ? await store.ads.getImage(id) : null;
        if (!img) return send(res, 404, 'not found', adsCors());
        // The id is the hash of the bytes: the same id never changes.
        return send(res, 200, img.bytes, adsCors({
          'content-type': img.mime,
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        }));
      }
      if (req.method === 'GET' && path.indexOf('/go/') === 0) {
        const code = decodeURIComponent(path.slice(4));
        return send(res, 200, goPage(code), { 'content-type': 'text/html; charset=utf-8' });
      }
      if (req.method === 'GET' && (path.indexOf('/admin/assets/') === 0 || path === '/admin/logo.svg' || path === '/admin/tunnel.svg')) {
        if (servePublic(path, res)) return;
        return send(res, 404, 'not found');
      }
      if (req.method === 'GET' && path === '/admin/api/home') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const sid = cookie(req, adminCookieName(req));
        const flash = takeFlash(admin, sid);
        return json(
          res,
          200,
          homePayload((await store.read()), file, {
            csrf: admin.csrf,
            sessionId: sid,
            ...flash,
            sessions: listSessions(),
            storage: await store.info(),
            backup: backups ? backups.status((await store.read()).settings) : null,
            readOnly,
            // Read-only secret rows (set or not, last 4 characters, the .env name); never a value.
            secrets: secretViews((await store.read()).settings, env),
            env,
            tokenStats: await (async () => {
              if (typeof reg.authStats !== 'function') return null;
              try {
                return await reg.authStats();
              } catch (e) {
                process.stderr.write('tokenStats: ' + ((e && e.message) || e) + '\n');
                return null;
              }
            })(),
          }),
        );
      }
      if (req.method === 'GET' && path === '/admin/api/support') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const telegramId = url.searchParams.get('telegramId') || '';
        return json(res, 200, { telegramId, messages: supportThread((await store.read()), telegramId).slice(-80) });
      }
      if (req.method === 'GET' && path === '/admin/api/dht') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        await readyDhtStats();
        const cfg = dhtConfig(env);
        const sidecar = await probeDhtSidecar(cfg, net);
        const settings = (await store.read()).settings;
        return json(res, 200, {
          ok: true,
          configured: !!cfg.enabled,
          sidecar,
          limit: { perMinute: dhtPerMinute(settings, env), windowSec: DHT_WINDOW_MS / 1000 },
          stats: dhtStatsView(Date.now()),
        });
      }
      if (req.method === 'GET' && path === '/admin/api/watch-rank') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        if (!watchRepo) return json(res, 200, { ok: false, error: 'unavailable' });
        const settings = (await store.read()).settings;
        const view = await watchRepo.adminRows(url.searchParams.get('q') || '');
        const rows = view.rows.map((r) => {
          const mod = { pinned: r.pinned, banned: r.banned };
          const st = {
            samples: r.samples,
            completed: r.completed,
            switched: r.switched,
            ttffMs: r.ttffMs,
            rebufferN: r.rebufferN,
            rebufferMs: r.rebufferMs,
            watchedSum: r.watchedSum,
            codecOk: r.codecOk,
            codecFail: r.codecFail,
          };
          const scored = scoreOf(st, 0, r.deviceClass, r.title, mod);
          return Object.assign({}, r, { score: scored.score, reason: scored.reason });
        });
        return json(res, 200, {
          ok: true,
          enabled: watchRankEnabled(settings),
          rows,
          voices: view.voices,
          codecs: view.codecs,
        });
      }
      if (req.method === 'GET' && path === '/admin/api/services') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const services = await probeAllServices((await store.read()).settings, net);
        return json(res, 200, { ok: true, services, botPoll: botPollSnapshot() });
      }
      if (req.method === 'GET' && path === '/admin/api/monitor') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        if (!monitor) return json(res, 200, { ok: false, error: readOnly ? 'read_only' : 'unavailable' });
        return json(res, 200, await monitor.snapshot());
      }
      if (req.method === 'GET' && path === '/admin/api/changelog') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        return json(res, 200, await changelog.get());
      }
      if (req.method === 'GET' && path === '/admin/api/reveal') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const codeId = url.searchParams.get('codeId') || '';
        const state = (await store.read());
        const row = (state.codes || []).find((c) => c.id === codeId && !c.revoked && c.plain);
        if (!row) return json(res, 404, { error: 'no_code' });
        await audit(file, 'code_reveal', codeId, admin);
        return json(res, 200, {
          id: row.id,
          plain: row.plain,
          formatted: formatCode(row.plain),
          openUrl: openAppUrl(state.settings.publicOrigin || '', row.plain),
        });
      }
      if (req.method === 'GET' && path === '/admin/api/payments') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const page = pagePayments((await store.read()), {
          q: url.searchParams.get('q') || '',
          from: Number(url.searchParams.get('from')) || 0,
          to: Number(url.searchParams.get('to')) || 0,
          offset: Number(url.searchParams.get('offset')) || 0,
          limit: Number(url.searchParams.get('limit')) || 20,
        });
        return json(res, 200, page);
      }
      if (req.method === 'GET' && path === '/admin/api/audit') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const page = pageAudit((await store.read()), {
          q: url.searchParams.get('q') || '',
          action: url.searchParams.get('action') || '',
          offset: Number(url.searchParams.get('offset')) || 0,
          limit: Number(url.searchParams.get('limit')) || 30,
        });
        return json(res, 200, page);
      }
      if (req.method === 'GET' && path === '/admin/api/fails') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const page = pageFails((await store.read()), {
          reason: url.searchParams.get('reason') || '',
          q: url.searchParams.get('q') || '',
          offset: Number(url.searchParams.get('offset')) || 0,
          limit: Number(url.searchParams.get('limit')) || 30,
        });
        return json(res, 200, page);
      }
      if (req.method === 'GET' && path === '/admin/api/ads') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const settings = (await store.read()).settings;
        const now = Date.now();
        const days = Math.max(1, Math.min(AD_STATS_DAYS, Number(url.searchParams.get('days')) || 30));
        const rows = store.ads ? await store.ads.since(mskDay(now - (days - 1) * 24 * 60 * 60 * 1000)) : [];
        return json(res, 200, { config: adsConfig(settings), stats: summarizeAdStats(rows, settings, days, now), csrf: admin.csrf });
      }
      if (req.method === 'GET' && path === '/admin/api/base-impact') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        return json(res, 200, baseChangeImpact((await store.read()), url.searchParams.get('base') || '', Date.now()));
      }
      if (req.method === 'GET' && path === '/admin/api/user') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const id = url.searchParams.get('id') || '';
        const sid = cookie(req, adminCookieName(req));
        const flash = takeFlash(admin, sid);
        const state = await store.read();
        const devices = await accountDevices(store, state, id);
        const payload = userPayload(state, id, { csrf: admin.csrf, ...flash, registry: (subId) => devices.get(subId) || [] });
        if (!payload) return json(res, 404, { error: 'not_found' });
        return json(res, 200, payload);
      }
      if (req.method === 'GET' && (path === '/admin' || path === '/admin/' || adminSectionPage(path))) {
        if (existsSync(SPA_INDEX)) return serveSpa(res);
        return send(res, 200, loginPage(adminOf(req) ? '' : ''), { 'content-type': 'text/html; charset=utf-8' });
      }
      if (req.method === 'GET' && path === '/admin/user') {
        const id = url.searchParams.get('id') || '';
        res.writeHead(302, { location: '/admin/?id=' + encodeURIComponent(id) });
        return res.end();
      }
      if (req.method === 'GET' && (path === '/admin/subscriptions.csv' || path === '/admin/users.csv' || path === '/admin/promos.csv')) {
        const admin = adminOf(req);
        if (!admin) return send(res, 401, 'login required');
        const state = (await store.read());
        const now = Date.now();
        const csv =
          path === '/admin/users.csv'
            ? usersCsv(state)
            : path === '/admin/promos.csv'
              ? promosCsv(state)
              : subscriptionsCsv(state, now);
        const name = path === '/admin/users.csv' ? 'omp-users.csv' : path === '/admin/promos.csv' ? 'omp-promos.csv' : 'omp-subscriptions.csv';
        return send(res, 200, csv, {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="' + name + '"',
        });
      }
      if (req.method === 'GET' && path === '/admin/donations.csv') {
        const admin = adminOf(req);
        if (!admin) return send(res, 401, 'login required');
        const csv = donateCsv(await store.read(), {
          status: url.searchParams.get('status') || '',
          method: url.searchParams.get('method') || '',
          from: url.searchParams.get('from') || '',
          to: url.searchParams.get('to') || '',
        });
        return send(res, 200, csv, {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="omp-donations.csv"',
        });
      }
      if (req.method === 'GET' && path === '/admin/api/donations') {
        const admin = adminOf(req);
        if (!admin) return json(res, 401, { auth: false });
        const state = await store.read();
        return json(res, 200, donateReport(state, Date.now(), {
          status: url.searchParams.get('status') || '',
          method: url.searchParams.get('method') || '',
          from: url.searchParams.get('from') || '',
          to: url.searchParams.get('to') || '',
        }));
      }
      if (req.method === 'GET' && path === '/admin/finance.csv') {
        const admin = adminOf(req);
        if (!admin) return send(res, 401, 'login required');
        const now = Date.now();
        const from = Number(url.searchParams.get('from')) || now - 30 * 24 * 60 * 60 * 1000;
        const to = Number(url.searchParams.get('to')) || now;
        const csv = paymentsCsv((await store.read()), from, to);
        return send(res, 200, csv, {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="omp-payments.csv"',
        });
      }
      if (req.method === 'POST' && path === '/admin/login/telegram') {
        const state = (await store.read());
        if (!String(state.settings.adminTelegramIds || '').trim()) {
          return json(res, 400, { ok: false, error: 'Сначала укажите Telegram id администраторов в настройках' });
        }
        if (!state.settings.botToken || !state.settings.botUsername) {
          return json(res, 400, { ok: false, error: 'Не задан бот Telegram (токен или username)' });
        }
        if (!loginPromptAllowed(clientIp(req), Date.now())) {
          return json(res, 429, { ok: false, error: 'Слишком много запросов входа. Подождите несколько минут.' });
        }
        const started = adminAuth
          ? adminAuth.startPanel(Date.now())
          : await store.update((cur) => startAdminPanelLogin(cur, { now: Date.now() }));
        if (started.error === 'too_many_pending') {
          return json(res, 429, { ok: false, error: 'Слишком много ожидающих входов. Подождите несколько минут.' });
        }
        const ip = clientIp(req);
        const ua = String(req.headers['user-agent'] || '').slice(0, 180);
        if (!adminAuth && !readOnly) {
          await store.update((cur) => {
            const adminLogins = (cur.adminLogins || []).map((l) => (l.token === started.token ? { ...l, ip, ua } : l));
            return { state: loginNote({ ...cur, adminLogins }, { at: Date.now(), ip, ua, result: 'pending', telegramId: '' }) };
          });
        }
        const ids = String(state.settings.adminTelegramIds || '').split(/[\s,;]+/).filter(Boolean);
        const ask = 'Подтвердите вход в админку\nIP: ' + (ip || '-') + '\nУстройство: ' + (ua || '-');
        for (let i = 0; i < ids.length; i++) {
          try {
            await sendCopied(store, state.settings.botToken, ids[i], ask, net, {
              inline: { inline_keyboard: [[{ text: 'Подтвердить вход', callback_data: 'alin:' + started.token }]] },
              copy: { id: 'login.ask', vars: { arg: ip || '-', text: ua || '-' }, state: '', lang: '' },
            });
          } catch (e) {
            /* one admin chat can fail */
          }
        }
        const deepLink = botDeepLink(state.settings, 'admin_' + started.token);
        if (!readOnly) {
          try {
            await audit(file, 'login_telegram_start', 'запрос');
          } catch (e) {
            /* audit must not block login */
          }
        }
        return json(res, 200, { ok: true, token: started.token, deepLink, expiresAt: started.expiresAt });
      }
      if (req.method === 'GET' && path === '/admin/login/telegram/status') {
        if (!loginStatusRate.allow(clientIp(req))) {
          res.setHeader('retry-after', String(loginStatusRate.retryAfter(clientIp(req)) || 60));
          return json(res, 429, { ok: false, error: 'rate' });
        }
        const token = url.searchParams.get('token') || '';
        let taken;
        if (adminAuth) {
          taken = adminAuth.takePanel({ token, now: Date.now() });
        } else {
          // Peek on the read snapshot: a pending or unknown token must not open a write transaction.
          // Only 'ok' consumes, inside update, so two concurrent polls still yield a single session.
          const peek = takeAdminPanelLogin(await store.read(), { token, now: Date.now() }).result;
          taken = peek.status === 'ok' ? await store.update((cur) => takeAdminPanelLogin(cur, { token, now: Date.now() })) : peek;
        }
        if (taken.status === 'ok') {
          const id = randomId() + randomId();
          const csrf = randomId();
          const now = Date.now();
          sessions.set(id, {
            csrf,
            exp: now + 12 * 60 * 60 * 1000,
            createdAt: now,
            lastSeen: now,
            telegramId: taken.telegramId || '',
          });
          if (!readOnly) {
            try {
              await audit(file, 'login', 'telegram ' + (taken.telegramId || ''), { telegramId: taken.telegramId || '' });
              const ip = clientIp(req);
              const ua = String(req.headers['user-agent'] || '').slice(0, 180);
              await store.update((cur) => ({
                state: loginNote(cur, { at: Date.now(), ip, ua, result: 'ok', telegramId: taken.telegramId || '' }),
              }));
            } catch (e) {
              /* ignore */
            }
          }
          res.setHeader('set-cookie', adminSetCookie(req, id));
          return json(res, 200, { ok: true, status: 'ok' });
        }
        return json(res, 200, { ok: false, status: taken.status || 'expired' });
      }
      if (req.method === 'GET' && path === '/admin/login/once') {
        if (!loginOnceRate.allow(clientIp(req))) {
          res.setHeader('retry-after', String(loginOnceRate.retryAfter(clientIp(req)) || 60));
          return send(res, 429, loginPage('Слишком много попыток входа. Подождите минуту.'), {
            'content-type': 'text/html; charset=utf-8',
          });
        }
        const token = url.searchParams.get('token') || '';
        let taken = { status: 'expired' };
        try {
          if (adminAuth) {
            taken = adminAuth.takeCli(await store.read(), { token, now: Date.now() });
          } else {
            // Peek without a write: only a valid token consumes (one serialized update).
            const peek = takeCliAdminLogin(await store.read(), { token, now: Date.now() }).result;
            taken = peek.status === 'ok' ? await store.update((cur) => takeCliAdminLogin(cur, { token, now: Date.now() })) : peek;
          }
        } catch (e) {
          taken = { status: 'expired' };
        }
        if (!taken || taken.status !== 'ok') {
          return send(res, 403, loginPage('Ссылка недействительна или уже использована'), {
            'content-type': 'text/html; charset=utf-8',
          });
        }
        const id = randomId() + randomId();
        const csrf = randomId();
        const now = Date.now();
        sessions.set(id, {
          csrf,
          exp: now + 12 * 60 * 60 * 1000,
          createdAt: now,
          lastSeen: now,
          via: 'cli',
        });
        res.setHeader('set-cookie', adminSetCookie(req, id));
        res.writeHead(302, { location: '/admin/' });
        return res.end();
      }
      if (req.method === 'POST' && path === '/admin/login') {
        if (!loginPasswordRate.allow(clientIp(req))) {
          res.setHeader('retry-after', String(loginPasswordRate.retryAfter(clientIp(req)) || 600));
          if (wantsJson(req)) return json(res, 429, { ok: false, error: 'rate' });
          return send(res, 429, loginPage('Слишком много попыток входа. Подождите несколько минут.'), {
            'content-type': 'text/html; charset=utf-8',
          });
        }
        try {
          await readBody(req);
        } catch (e) {
          /* a bad body still rejects; it must not 500 */
        }
        // Password login is disabled: no audit row per attempt, a flood would evict real admin actions.
        if (wantsJson(req)) {
          return json(res, 403, { ok: false, error: 'Вход по паролю отключён. Войдите через Telegram.' });
        }
        return send(res, 403, loginPage('Вход по паролю отключён. Войдите через Telegram.'), {
          'content-type': 'text/html; charset=utf-8',
        });
      }
      const admin = adminOf(req);
      if (req.method === 'POST' && path.indexOf('/admin/') === 0) {
        const body = await readBody(req, path === '/admin/ads/image' ? BODY_LIMIT_BYTES : JSON_BODY_LIMIT_BYTES);
        if (path === '/admin/api/dht/probe') {
          if (!admin) return json(res, 401, { auth: false });
          if (body.csrf !== admin.csrf) return json(res, 403, { ok: false, error: 'forbidden' });
          const probed = await runDhtProbe(admin);
          return json(res, probed.http, probed.body);
        }
        if (!admin || body.csrf !== admin.csrf) return send(res, 403, 'forbidden');
        if (path !== '/admin/logout' && roleOf((await store.read()).settings, admin) !== 'full') {
          return json(res, 403, { ok: false, error: 'Режим только просмотра' });
        }
        if (path === '/admin/watch-rank') {
          if (!watchRepo) return json(res, 200, { ok: false, error: 'unavailable' });
          if (body.infohash) {
            const saved = await watchRepo.setMod(
              { infohash: body.infohash, pinned: body.pinned === true || body.pinned === 'true', banned: body.banned === true || body.banned === 'true', note: body.note },
              Date.now(),
            );
            if (!saved) return json(res, 200, { ok: false, error: 'bad_request' });
            await audit(file, 'watch_rank_mod', String(body.infohash).slice(0, 40), admin);
            return json(res, 200, { ok: true });
          }
          if (body.enabled !== undefined) {
            const enabled = body.enabled === true || body.enabled === 'true';
            await store.update((state) => ({ state: { ...state, settings: { ...state.settings, watchRankEnabled: enabled } } }));
            await audit(file, 'watch_rank_flag', enabled ? 'on' : 'off', admin);
            return json(res, 200, { ok: true, enabled });
          }
          return json(res, 200, { ok: false, error: 'bad_request' });
        }
        if (path === '/admin/monitor/run' || path === '/admin/monitor/config') {
          if (!monitor) return json(res, 200, { ok: false, error: 'Мониторинг недоступен на этом экземпляре' });
          if (path === '/admin/monitor/run') {
            const already = monitor.isRunning();
            // The run takes minutes (every tracker); the tab polls GET /admin/api/monitor until it ends.
            // only=failed: «Перепроверить все ошибки», only the checks that were red in the last run
            const onlyFailed = body.only === 'failed';
            // ids: «Перепроверить» on one row (a tracker sends its red checks). Never joins a run that is going.
            if (body.ids !== undefined) {
              const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === 'string' && /^[A-Za-z0-9:._/-]{1,120}$/.test(x)) : [];
              if (!ids.length || ids.length > 10 || ids.length !== body.ids.length) return json(res, 200, { ok: false, error: 'Неверный список проверок' });
              if (already) return json(res, 200, { ok: false, busy: true, error: 'Уже идёт проверка, дождитесь конца' });
              void monitor.run('recheck', { ids });
              await audit(file, 'monitor_run', 'перепроверка: ' + ids.join(', ').slice(0, 200), admin);
              return json(res, 200, { ok: true, started: true, running: true, ids });
            }
            void (onlyFailed ? monitor.run('recheck', { only: 'failed' }) : monitor.run('manual'));
            if (!already) await audit(file, 'monitor_run', onlyFailed ? 'только ошибки' : 'ok', admin);
            return json(res, 200, { ok: true, started: !already, running: true });
          }
          const saved = await saveMonitorConfig(store, body);
          if (saved.ok) await audit(file, 'monitor_config', 'Интервал: ' + saved.intervalMin + ' мин', admin);
          return json(res, 200, saved);
        }
        // settings.baseDevices: a whole number 1-20; a bad value keeps the current one and says so
        const badBase = path === '/admin/settings' && body.baseDevices !== undefined && body.baseDevices !== '' && !validBase(body.baseDevices);
        // Lowering the base cuts every subscription without an individual limit: only with confirm=yes. Without it
        // nothing is saved and the answer says what it would do.
        const baseImpact =
          path === '/admin/settings' && !badBase && body.baseDevices !== undefined && body.baseDevices !== ''
            ? baseChangeImpact((await store.read()), body.baseDevices, Date.now())
            : null;
        const lowerBlocked = !!(baseImpact && baseImpact.lowering && !confirmed(body));
        if ((path === '/admin/settings' || path === '/admin/services') && !lowerBlocked) {
          const beforeSettings = (await store.read()).settings;
          const beforeSnap = snapshotSettings(beforeSettings);
          const baseBefore = baseDevices(beforeSettings);
          const beforeRates = beforeSettings.rates;
          const beforePrice = JSON.parse(JSON.stringify({ priceRub: beforeSettings.priceRub, extraDeviceRub: beforeSettings.extraDeviceRub, rates: beforeRates || {} }));
          await store.update((state) => {
            const merged = mergeSettings(state.settings, body);
            return { state: { ...state, settings: { ...merged, rates: applyRateSettings(merged.rates, body, Date.now()) } } };
          });
          const afterSettings = (await store.read()).settings;
          const baseAfter = baseDevices(afterSettings);
          const rateNote = rateAuditText(beforeRates, afterSettings.rates);
          const diff = priceRateDiff(beforePrice, {
            priceRub: afterSettings.priceRub,
            extraDeviceRub: afterSettings.extraDeviceRub,
            rates: afterSettings.rates,
          });
          await audit(
            file,
            path === '/admin/services' ? 'services_save' : 'settings_save',
            (baseAfter !== baseBefore
              ? 'Базовых устройств: ' + baseBefore + ' → ' + baseAfter +
                  (baseImpact && baseImpact.lowering ? ' (подписок затронуто: ' + baseImpact.subscriptions + ', устройств отключено: ' + baseImpact.devices + ')' : '')
              : 'ok') + (rateNote ? '; ' + rateNote : ''),
            admin,
            { before: beforeSnap, diff },
          );
          if (wantsJson(req) && path === '/admin/services') {
            const services = await probeAllServices((await store.read()).settings, net);
            return json(res, 200, { ok: true, services, botPoll: botPollSnapshot() });
          }
        }
        let flashed = '';
        let flashPromo = '';
        let flashText = '';
        let flashError = '';
        let redirectTo = '/admin';
        let extra = null;
        if (badBase) flashError = 'Базовых устройств: целое число от 1 до 20 - оставлено прежнее значение';
        if (path === '/admin/settings' && !lowerBlocked && badBackupSetting(body)) {
          flashError = 'Бэкап Postgres: каждые 1-168 часов, хранить 1-365 дней (целые числа) - оставлено прежнее значение';
        }
        if (path === '/admin/settings' && !lowerBlocked && badDhtSetting(body)) {
          const msg = 'DHT: целое число от 0 до 1000 - оставлено прежнее значение';
          flashError = flashError ? flashError + ' ' + msg : msg;
        }
        if ((path === '/admin/settings' || path === '/admin/donate') && ratePinError(body)) {
          const msg = ratePinError(body);
          flashError = flashError ? flashError + ' ' + msg : msg;
        }
        if (lowerBlocked) {
          flashError =
            'Снижение базы ' + baseImpact.from + ' → ' + baseImpact.to + ' требует подтверждения: затронет подписок: ' +
            baseImpact.subscriptions + ', перестанут работать устройств: ' + baseImpact.devices + '. Настройки не сохранены.';
          extra = { baseImpact };
        }
        if (path === '/admin/find') {
          const found = adminFind((await store.read()), body.q || '', Date.now());
          if (found) {
            redirectTo = '/admin/?id=' + encodeURIComponent(found.account.id);
            if (wantsJson(req)) return json(res, 200, { ok: true, redirect: redirectTo });
            res.writeHead(302, { location: redirectTo });
            return res.end();
          }
          flashError = 'Никого не нашли по «' + (body.q || '') + '»';
          redirectTo = '/admin/';
        }
        if (path === '/admin/issue') {
          const days = Number(body.days) || 0;
          const result = await store.update((state) =>
            issueActivation(state, {
              email: body.email,
              telegramId: body.telegramId,
              days,
              now: Date.now(),
            }),
          );
          if (result.error === 'device_limit') {
            flashError =
              'Лимит устройств: привязано ' +
              result.bound +
              ' из ' +
              result.deviceLimit +
              ', свободного кода нет. Отвяжите устройство или купите доп. устройство.';
            if (result.account && result.account.id) redirectTo = '/admin/?id=' + encodeURIComponent(result.account.id);
          } else if (result.error || !result.code) flashError = 'Не удалось выдать код';
          else {
            flashed = result.code;
            const until = mskDate(result.paidUntil);
            flashText = result.created
              ? 'Новая подписка на ' + result.days + ' дн. до ' + until
              : result.reused
                ? 'Свободный код подписки до ' + until + ' (новый слот не создан)'
                : 'Код добавлен к подписке до ' + until;
            const fresh = (await store.read());
            const text =
              'Код подписки OMP: ' +
              result.code +
              '\nПодписка до ' +
              until +
              '.\nВведите его в OMP на телефоне. На другом устройстве он не сработает.';
            if (body.channel === 'telegram' && result.account.telegramId) {
              const copy = copyFor(fresh, result.account.telegramId, { id: 'issue.code', vars: { code: '<code>' + formatCode(result.code) + '</code>', until }, raw: ['code'] });
              await sendCopied(store, fresh.settings.botToken, result.account.telegramId, copyText('issue.code', copy.lang, { code: result.code, until }), net, {
                copy,
              });
            }
            if (body.channel === 'email' && result.account.email) {
              await sendMail(fresh.settings, { to: result.account.email, subject: 'Код подписки OMP', text });
            }
            await audit(file, 'issue', (result.account && result.account.id) || '', admin);
            if (result.account && result.account.id) redirectTo = '/admin/?id=' + encodeURIComponent(result.account.id);
          }
        }
        if (path === '/admin/issue-bulk') {
          const result = await store.update((state) =>
            issueMany(state, { count: body.count, days: Number(body.days) || 0, now: Date.now() }),
          );
          extra = { codes: result.codes || [] };
          flashText = 'Выдано кодов: ' + ((result.codes && result.codes.length) || 0);
          await audit(file, 'bulk_issue', String((result.codes && result.codes.length) || 0), admin);
          redirectTo = '/admin/?tab=subs';
        }
        if (path === '/admin/grant') {
          const days =
            body.days === 'custom' ? Number(body.daysCustom) || 0 : Number(body.days) || 0;
          const result = await store.update((state) =>
            grantDays(state, { accountId: body.accountId, telegramId: body.telegramId, days, now: Date.now() }),
          );
          if (result.error) flashError = 'Не удалось выдать дни';
          else {
            flashed = result.code || '';
            flashText = 'Выдано +' + result.days + ' дн. до ' + mskDate(result.paidUntil);
            if (result.limitReached) flashText += '. Лимит устройств достигнут, новый код не выдан';
            const fresh = (await store.read());
            const acc = fresh.accounts.find((a) => a.id === result.accountId);
            if (acc && acc.telegramId) {
              const rec = copyRecipient(fresh, acc.id, Date.now());
              const note = grantUserMessage(fresh.settings.publicOrigin || '', result, rec.lang);
              try {
                await sendCopied(store, fresh.settings.botToken, acc.telegramId, note.text, net, {
                  parseMode: note.parseMode,
                  inline: note.inline,
                  keyboard: note.keyboard,
                  copy: note.copy ? { ...note.copy, state: rec.state, lang: rec.lang } : undefined,
                });
              } catch (e) {
                /* days are granted; the notice is best effort */
              }
            }
          }
          if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
        }
        if (path === '/admin/grant-bulk') {
          const picked = bulkIds(body.accountIds);
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else if (picked.error) flashError = 'За раз не больше 50';
          else {
            const result = await store.update((state) =>
              grantDaysMany(state, { accountIds: body.accountIds, days: Number(body.days) || 0, now: Date.now() }),
            );
            if (result.error === 'too_many') flashError = 'За раз не больше 50';
            else if (result.error || !result.count) flashError = 'Не удалось выдать дни';
            else {
              flashText = 'Выдано дней: ' + result.count;
              const fresh = await store.read();
              const grants = result.grants || [];
              for (let i = 0; i < grants.length; i++) {
                const granted = grants[i];
                const acc = fresh.accounts.find((a) => a.id === granted.accountId);
                if (!acc || !acc.telegramId) continue;
                try {
                  const rec = copyRecipient(fresh, acc.id, Date.now());
                  const note = grantUserMessage(fresh.settings.publicOrigin || '', granted, rec.lang);
                  await sendCopied(store, fresh.settings.botToken, acc.telegramId, note.text, net, {
                    parseMode: note.parseMode,
                    inline: note.inline,
                    keyboard: note.keyboard,
                    copy: note.copy ? { ...note.copy, state: rec.state, lang: rec.lang } : undefined,
                  });
                } catch (e) {
                  /* days are granted; the notice is best effort */
                }
              }
            }
            await audit(file, 'grant_bulk', String((result && result.count) || 0), admin);
          }
        }
        if (path === '/admin/message') {
          const state = (await store.read());
          const acc = state.accounts.find((a) => a.id === body.accountId);
          const text = String(body.text || '').trim();
          if (!acc || !acc.telegramId || !text) flashError = 'Нет Telegram или пустой текст';
          else {
            const sent = await telegramSend(state.settings.botToken, acc.telegramId, text, net);
            if (sent.ok) {
              await store.update((cur) =>
                appendSupportMessage(cur, {
                  telegramId: acc.telegramId,
                  text,
                  direction: 'out',
                  now: Date.now(),
                  via: 'panel',
                }),
              );
              if (!isQuiet(body)) flashText = 'Сообщение отправлено';
            } else flashError = 'Telegram не принял сообщение';
          }
          if (!isQuiet(body) && body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
        }
        if (path === '/admin/message-bulk') {
          const text = String(body.text || '').trim();
          const picked = bulkIds(body.accountIds);
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else if (picked.error) flashError = 'За раз не больше 50';
          else if (!text || !picked.ids.length) flashError = 'Нет текста или никого не выбрано';
          else {
            const state = await store.read();
            let sentCount = 0;
            let skipped = 0;
            for (let i = 0; i < picked.ids.length; i++) {
              const acc = state.accounts.find((a) => a.id === picked.ids[i]);
              if (!acc || !acc.telegramId) {
                skipped++;
                continue;
              }
              let ok = false;
              try {
                const sent = await telegramSend(state.settings.botToken, acc.telegramId, text, net);
                ok = !!(sent && sent.ok);
              } catch (e) {
                ok = false;
              }
              if (!ok) {
                skipped++;
                continue;
              }
              try {
                await store.update((cur) =>
                  appendSupportMessage(cur, {
                    telegramId: acc.telegramId,
                    text,
                    direction: 'out',
                    now: Date.now(),
                    via: 'panel',
                  }),
                );
                sentCount++;
              } catch (e) {
                skipped++;
              }
            }
            flashText = 'Отправлено: ' + sentCount + ', пропущено: ' + skipped;
            await audit(file, 'message_bulk', String(sentCount), admin);
          }
        }
        if (path === '/admin/promo') {
          const count = Number(body.count) || 1;
          // 0 days is allowed for a promo that only gives bonus device slots
          const promoDays = body.days === undefined || body.days === '' ? 1 : Number(body.days) || 0;
          const result = await store.update((state) =>
            count > 1
              ? createPromos(state, {
                  count,
                  days: promoDays,
                  maxUses: Number(body.maxUses) || 1,
                  bonusSlots: Number(body.bonusSlots) || 0,
                  bonusDays: Number(body.bonusDays) || 0,
                  expiresAt: Number(body.expiresDays) > 0 ? Date.now() + Number(body.expiresDays) * 24 * 60 * 60 * 1000 : 0,
                  discountPercent: Number(body.discountPercent) || 0,
                  now: Date.now(),
                })
              : createPromo(state, {
                  code: body.code,
                  days: promoDays,
                  maxUses: Number(body.maxUses) || 1,
                  bonusSlots: Number(body.bonusSlots) || 0,
                  bonusDays: Number(body.bonusDays) || 0,
                  expiresAt: Number(body.expiresDays) > 0 ? Date.now() + Number(body.expiresDays) * 24 * 60 * 60 * 1000 : 0,
                  discountPercent: Number(body.discountPercent) || 0,
                  now: Date.now(),
                }),
          );
          if (result.error && !(result.promos && result.promos.length)) flashError = 'Не удалось создать промокод';
          else if (result.promos) {
            extra = {
              promos: result.promos.map((p) => ({ code: p.code, days: p.days, maxUses: p.maxUses, bonusSlots: p.bonusSlots || 0, bonusDays: p.bonusDays || 0 })),
            };
            flashText = 'Создано промокодов: ' + result.promos.length;
            await audit(file, 'bulk_promo', String(result.promos.length), admin);
          } else if (result.promo) flashPromo = result.promo.code;
          redirectTo = '/admin/?tab=promos';
        }
        if (path === '/admin/promo-revoke') {
          await store.update((state) => ({ state: revokePromo(state, body.promoId || '') }));
          flashText = 'Промокод отозван';
          redirectTo = '/admin/?tab=promos';
        }
        if (path === '/admin/promo-revoke-bulk') {
          const picked = bulkIds(body.promoIds);
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else if (picked.error) flashError = 'За раз не больше 50';
          else {
            const result = await store.update((state) => revokePromos(state, body.promoIds));
            if (result.error === 'too_many') flashError = 'За раз не больше 50';
            else flashText = 'Отозвано промокодов: ' + (result.count || 0);
            await audit(file, 'promo_revoke_bulk', String((result && result.count) || 0), admin);
          }
          redirectTo = '/admin/?tab=promos';
        }
        if (path === '/admin/unbind') {
          await store.update((state) => ({
            state: logAudit(unbindCode(state, body.codeId || ''), {
              action: 'unbind',
              detail: body.codeId || '',
              now: Date.now(),
              actor: adminActor(admin),
            }),
          }));
          flashText = 'Устройство сброшено, выдан новый код';
          if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
        }
        if (path === '/admin/device-revoke') {
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else {
            // The panel sends the registry row id; a bare codeId (older panel page) still works.
            const picked = body.deviceRowId ? await reg.deviceRow(body.deviceRowId) : null;
            const codeId = picked ? picked.code_id : body.codeId || '';
            const before = await reg.activeRowForCode(codeId);
            const out =
              picked && picked.status !== 'active'
                ? { error: 'not_bound' }
                : await store.update((state) =>
                    revokeDevice(state, { accountId: body.accountId || '', codeId, now: Date.now(), actor: adminActor(admin) }),
                  );
            if (out.ok && before) await reg.setRevokeReason(before.id, 'admin');
            if (out.error === 'not_bound') flashError = 'Устройство уже отвязано';
            else if (out.error) flashError = 'Устройство не найдено';
            else {
              flashText = 'Устройство ' + out.device + '… отозвано: токен больше не действует, для слота выпущен новый код';
              if (out.telegramId) {
                let told = false;
                try {
                  const cur = (await store.read());
                  const copy = copyFor(cur, out.telegramId, { id: 'error.revoke', vars: { device: out.device } });
                  told = (await sendCopied(store, cur.settings.botToken, out.telegramId, revokeNoticeText(out.device, copy.lang), net, {
                    keyboard: mainKeyboard(copy.lang),
                    copy,
                  })).ok;
                } catch (e) {
                  told = false;
                }
                flashText += told ? '. Пользователю отправлено сообщение' : '. Сообщение в Telegram не ушло';
              } else flashText += '. У пользователя нет Telegram, сообщение не отправлено';
            }
          }
          if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
        }
        if (path === '/admin/limit') {
          const out = await store.update((state) =>
            setDeviceLimit(state, {
              accountId: body.accountId || '',
              limitOverride: body.limitOverride,
              extraSlots: body.extraSlots,
              now: Date.now(),
              actor: adminActor(admin),
            }),
          );
          if (out.error === 'no_subscription') flashError = 'Нет подписки';
          else if (out.error) flashError = 'Индивидуальный лимит: пусто или целое число от 1, доп. устройства от 0 (не больше 20)';
          else if (out.unchanged) flashText = 'Лимит не изменился';
          else flashText = 'Лимит устройств: ' + out.total + ' (' + out.text + ')';
          if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
        }
        if (path === '/admin/bonus') {
          const out = await store.update((state) =>
            grantBonus(state, {
              accountId: body.accountId || '',
              count: body.count,
              days: body.days,
              reason: body.reason,
              now: Date.now(),
              actor: adminActor(admin),
            }),
          );
          if (out.error === 'no_subscription') flashError = 'Нет подписки';
          else if (out.error) flashError = 'Бонус: устройств от 1 до 20, дней пусто (навсегда) или от 1 до 3650';
          else flashText = 'Бонусные устройства выданы. Лимит: ' + out.total + ' (' + out.text + ')';
          if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
        }
        if (path === '/admin/bonus-remove') {
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else {
            const out = await store.update((state) =>
              removeBonus(state, { accountId: body.accountId || '', bonusId: body.bonusId || '', now: Date.now(), actor: adminActor(admin) }),
            );
            if (out.error === 'no_subscription') flashError = 'Нет подписки';
            else if (out.error) flashError = 'Бонус не найден';
            else flashText = 'Бонус снят. Лимит: ' + out.total + ' (' + out.text + ')';
          }
          if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
        }
        if (path === '/admin/subtract') {
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else {
            const out = await store.update((state) =>
              subtractDays(state, { accountId: body.accountId || '', days: body.days, now: Date.now(), actor: adminActor(admin) }),
            );
            if (out.error === 'no_subscription') flashError = 'Нет подписки';
            else if (out.error) flashError = 'Дней: целое число от 1 до 3650';
            else flashText = 'Убавлено ' + out.days + ' дн., подписка до ' + mskDateTime(out.paidUntil);
          }
          if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
        }
        if (path === '/admin/swaps-reset') {
          const out = await store.update((state) =>
            resetSwaps(state, { accountId: body.accountId || '', now: Date.now(), actor: adminActor(admin) }),
          );
          if (out.error) flashError = 'Нет подписки';
          else flashText = 'Счётчик смен устройства сброшен';
          if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
        }
        if (path === '/admin/payment-confirm' || path === '/admin/payment-reject') {
          const confirm = path === '/admin/payment-confirm';
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else {
            const args = { operationId: body.operationId || '', now: Date.now(), actor: adminActor(admin) };
            const out = await store.update((state) => (confirm ? confirmPendingPayment(state, args) : rejectPendingPayment(state, args)));
            if (out.error === 'already') flashError = 'Платёж уже обработан';
            else if (out.error === 'not_found') flashError = 'Платёж не найден';
            else if (!confirm) {
              flashText = 'Платёж отклонён';
              const cur = (await store.read());
              const chat = out.accountId ? telegramOf(cur, out.accountId) : '';
              if (chat) {
                try {
                  const sum = String(out.amount || '').trim();
                  const copy = copyFor(cur, chat, { id: 'pay.rejected', vars: { amount: sum ? ' ' + sum + ' ₽' : '' } });
                  const told = await sendCopied(store, cur.settings.botToken, chat, rejectUserText(out.amount, copy.lang), net, {
                    keyboard: mainKeyboard(copy.lang),
                    copy,
                  });
                  flashText += told.ok ? '. Пользователю отправлено сообщение' : '. Сообщение в Telegram не ушло';
                } catch (e) {
                  flashText += '. Сообщение в Telegram не ушло';
                }
              }
            }
            else if (out.error) flashError = 'Платёж снят с ожидания, но не применён: ' + out.error;
            else {
              flashText = out.kind === 'renew' ? 'Платёж подтверждён: подписка до ' + mskDateTime(out.paidUntil) : 'Платёж подтверждён';
              try {
                const freshConfirm = await store.read();
                await tellPayment(freshConfirm, out, net, store);
                await flushReferralNotices(store, net);
              } catch (e) {
                /* the payment is applied; the Telegram notice is best effort */
              }
            }
            if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
            else redirectTo = '/admin/?tab=finance';
          }
        }
        if (path === '/admin/payment-refund') {
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else {
            const operationId = String(body.operationId || '');
            const cur = await store.read();
            const payment = (cur.payments || []).find((p) => p.operationId === operationId);
            const account = payment ? (cur.accounts || []).find((a) => a.id === payment.accountId) : null;
            const charge = operationId.indexOf('stars:') === 0 ? operationId.slice(6) : '';
            if (!payment || payment.provider !== 'stars' || !charge || !account || !account.telegramId) flashError = 'Это не оплата звёздами';
            else if (payment.error === 'refunded') flashError = 'Звёзды уже возвращены';
            // amount / bad_label: the Stars were taken but nothing was applied, so they can still be returned.
            else if (payment.error && payment.error !== 'amount' && payment.error !== 'bad_label') flashError = 'Этот платёж не возвратить';
            else {
              const sent = await telegramMethod(
                cur.settings.botToken,
                'refundStarPayment',
                { user_id: Number(account.telegramId), telegram_payment_charge_id: charge },
                net,
              );
              const already = /already refunded|CHARGE_ALREADY_REFUNDED/i.test(sent.description || '');
              if (!sent.ok && !already) flashError = 'Telegram не вернул звёзды';
              else {
                await store.update((state) => ({
                  state: {
                    ...state,
                    payments: state.payments.map((p) =>
                      p.operationId === operationId ? { ...p, error: 'refunded', refundedAt: Date.now() } : p,
                    ),
                  },
                }));
                await audit(file, 'stars_refund', operationId, admin);
                flashText = 'Звёзды возвращены. Дни подписки этой кнопкой не снимаются.';
              }
            }
            if (body.accountId) redirectTo = '/admin/?id=' + encodeURIComponent(body.accountId);
            else redirectTo = '/admin/?tab=finance';
          }
        }
        if (path === '/admin/ads/config') {
          const before = adsConfig((await store.read()).settings);
          const r = applyAdsSettings((await store.read()).settings, body);
          if (r.error) flashError = r.error;
          else {
            await store.update((state) => ({ state: { ...state, settings: { ...state.settings, ads: { ...r.config, banners: adsConfig(state.settings).banners } } } }));
            await audit(file, 'ads_config', 'Реклама: ' + adsSettingsDiff(before, r.config), admin);
            flashText = 'Настройки рекламы сохранены';
          }
          redirectTo = '/admin/?tab=ads';
        }
        if (path === '/admin/donate') {
          const beforeSettings = (await store.read()).settings;
          const beforeRates = beforeSettings.rates;
          const beforePrice = JSON.parse(JSON.stringify({ priceRub: beforeSettings.priceRub, extraDeviceRub: beforeSettings.extraDeviceRub, rates: beforeRates || {} }));
          await store.update((state) => ({
            state: {
              ...state,
              settings: {
                ...mergeSettings(state.settings, {
                  cryptoRateUsdt: body.cryptoRateUsdt,
                  cryptoRateTon: body.cryptoRateTon,
                  cryptoRateBtc: body.cryptoRateBtc,
                }),
                donate: applyDonateSettings(state.settings.donate, body),
                rates: applyRateSettings(state.settings.rates, body, Date.now()),
              },
            },
          }));
          try {
            await ensureRates(store, net, Date.now());
          } catch (e) {
            /* a rate host can fail; the saved pin and the last good rate stay */
          }
          const afterSettings = (await store.read()).settings;
          const rateNote = rateAuditText(beforeRates, afterSettings.rates);
          const diff = priceRateDiff(beforePrice, {
            priceRub: afterSettings.priceRub,
            extraDeviceRub: afterSettings.extraDeviceRub,
            rates: afterSettings.rates,
          });
          await audit(file, 'donate_settings', rateNote || 'Донат', admin, { diff });
          flashText = 'Настройки доната сохранены';
          redirectTo = '/admin/?tab=donations';
        }
        if (path === '/admin/donate/confirm') {
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else {
            const id = String(body.id || '');
            const out = await store.update((state) => confirmDonateHold(state, { id, now: Date.now() }));
            if (out.error === 'not_found') flashError = 'Удержанный донат не найден';
            else if (out.error) flashError = 'Донат не подтверждён: ' + out.error;
            else {
              await audit(file, 'donate_confirm', id, admin);
              flashText = 'Донат подтверждён. Подписка не продлена.';
              try {
                await finishDonate(await store.read(), out, net, store);
              } catch (e) {
                /* the donation is stored either way */
              }
            }
          }
          redirectTo = '/admin/?tab=donations';
        }
        if (path === '/admin/donate/refund') {
          if (!confirmed(body)) flashError = 'Нужно подтверждение';
          else {
            const id = String(body.id || '');
            const changed = await store.update((state) => {
              const next = markDonateRefund(state, { id, now: Date.now() });
              return { state: next, result: { ok: next !== state } };
            });
            if (!changed.ok) flashError = 'Донат не найден или уже отмечен';
            else {
              await audit(file, 'donate_refund', id, admin);
              flashText = 'Возврат отмечен. Деньги этой кнопкой не уходят.';
            }
          }
          redirectTo = '/admin/?tab=donations';
        }
        if (path === '/admin/donate/hide') {
          const id = String(body.id || '');
          const field = body.field === 'comment' ? 'comment' : 'name';
          await store.update((state) => ({ state: hideDonateField(state, { id, field }) }));
          await audit(file, 'donate_hide', field + ' ' + id, admin);
          flashText = field === 'comment' ? 'Комментарий скрыт или возвращён' : 'Имя скрыто или возвращено';
          redirectTo = '/admin/?tab=donations';
        }
        if (path === '/admin/referral') {
          let note = '';
          await store.update((state) => {
            const r = applyReferralPost(body, state, { now: Date.now(), actor: adminActor(admin) });
            note = r.note || '';
            return { state: r.state, result: { ok: true } };
          });
          flashText = note || 'Реферальная программа сохранена';
          redirectTo = '/admin/?tab=referral';
        }
        if (path === '/admin/ads/banner') {
          const r = await store.update((state) => {
            const out = saveBanner(state.settings, body.banner || body);
            if (out.error) return { state, result: out };
            return { state: { ...state, settings: out.settings }, result: out };
          });
          if (r.error) flashError = r.error;
          else {
            const b = r.banner;
            await audit(file, r.created ? 'ads_banner_add' : 'ads_banner_save', b.title + ' · ' + b.advertiser + ' · erid ' + b.erid, admin);
            flashText = r.created ? 'Баннер добавлен' : 'Баннер сохранён';
            extra = { bannerId: b.id };
            await gcImages();
          }
          redirectTo = '/admin/?tab=ads';
        }
        if (path === '/admin/ads/banner-remove') {
          if (!confirmed(body)) flashError = 'Удаление баннера требует подтверждения';
          else {
            const r = await store.update((state) => {
              const out = removeBanner(state.settings, body.id);
              if (out.error) return { state, result: out };
              return { state: { ...state, settings: out.settings }, result: out };
            });
            if (r.error) flashError = r.error;
            else {
              await audit(file, 'ads_banner_remove', r.banner.title + ' · ' + r.banner.advertiser + ' · erid ' + r.banner.erid, admin);
              flashText = 'Баннер удалён';
              await gcImages();
            }
          }
          redirectTo = '/admin/?tab=ads';
        }
        if (path === '/admin/ads/image') {
          const img = decodeAdImage(body);
          if (img.error) flashError = img.error;
          else if (!store.ads) flashError = 'Картинки рекламы хранятся только в Postgres';
          else {
            await store.ads.putImage(img, Date.now());
            extra = { imageId: img.id };
            flashText = 'Картинка загружена';
          }
          redirectTo = '/admin/?tab=ads';
        }
        if (path === '/admin/password') {
          flashError = 'Вход по паролю отключён';
          redirectTo = '/admin/?tab=security';
        }
        if (path === '/admin/logout') {
          const sid = cookie(req, adminCookieName(req));
          sessions.delete(sid);
          await audit(file, 'logout', 'ok', admin);
          res.setHeader('set-cookie', adminSetCookie(req, '', 0));
          if (wantsJson(req)) return json(res, 200, { ok: true, redirect: '/admin/' });
          res.writeHead(302, { location: '/admin/' });
          return res.end();
        }
        if (path === '/admin/session-revoke') {
          const target = body.sessionId || '';
          const sid = cookie(req, adminCookieName(req));
          if (target && target !== sid) {
            sessions.delete(target);
            await audit(file, 'session_revoke', 'ok', admin);
            flashText = 'Сессия завершена';
          }
          redirectTo = '/admin#security';
        }
        if (path === '/admin/grant' && !flashError && flashText) {
          await audit(file, 'grant', (body.accountId || '') + ' ' + flashText, admin);
        }
        if (path === '/admin/promo' && flashPromo) {
          await audit(file, 'promo_create', flashPromo, admin);
        }
        if (path === '/admin/support') {
          const telegramId = String(body.telegramId || '').trim();
          const text = String(body.text || '').trim();
          if (!telegramId || !text) flashError = 'Нужны Telegram id и текст';
          else {
            const state = (await store.read());
            const sent = await sendCopied(store, state.settings.botToken, telegramId, text, net, {
              copy: copyFor(state, telegramId, { id: 'support.relay', vars: { text } }),
            });
            if (!sent.ok) flashError = 'Telegram не принял сообщение';
            else {
              await store.update((cur) =>
                appendSupportMessage(cur, { telegramId, text, direction: 'out', now: Date.now(), via: 'panel' }),
              );
              flashText = 'Ответ отправлен';
            }
          }
          redirectTo = '/admin/';
        }
        if (path === '/admin/support-close') {
          const telegramId = String(body.telegramId || '').trim();
          const state = (await store.read());
          const rows = supportThread(state, telegramId);
          const closedAt = Number((state.supportClosed || {})[telegramId] || 0);
          const lastAt = rows.reduce((max, row) => Math.max(max, row.at || 0), 0);
          if (!telegramId || !rows.length || (closedAt && lastAt <= closedAt)) flashError = 'Диалог уже закрыт';
          else {
            const copy = copyFor(state, telegramId, { id: 'support.closed', vars: {} });
            const sent = await sendCopied(store, state.settings.botToken, telegramId, copyText('support.closed', copy.lang), net, {
              copy,
            });
            if (!sent.ok) flashError = 'Telegram не принял сообщение';
            else {
              await store.update((cur) => closeSupportThread(cur, { telegramId, now: Date.now() }));
              flashText = 'Диалог завершён';
            }
          }
          redirectTo = '/admin/';
        }
        if (path === '/admin/message' && flashText.indexOf('отправлено') >= 0) {
          await audit(file, 'message', body.accountId || '', admin);
        }
        if (path === '/admin/support' && flashText) {
          await audit(file, 'support_reply', body.telegramId || '', admin);
        }
        if (path === '/admin/support-close' && flashText) {
          await audit(file, 'support_close', body.telegramId || '', admin);
        }
        if (flashed || flashPromo || flashText || flashError) {
          const sid = cookie(req, adminCookieName(req));
          const cur = sessions.get(sid) || admin;
          sessions.set(sid, {
            ...cur,
            flash: flashed,
            flashPromo,
            flashText,
            flashError,
          });
        }
        if (wantsJson(req)) {
          return json(res, 200, {
            ok: !flashError,
            redirect: redirectTo,
            flash: { code: flashed, promo: flashPromo, text: flashText, error: flashError },
            extra,
          });
        }
        res.writeHead(302, { location: redirectTo });
        return res.end();
      }
      if (req.method === 'POST' && path === '/v1/ads/event') {
        // Impressions and clicks, summed per MSK day: no device id and no IP are stored.
        const ip = clientIp(req);
        if (!adEventRate.allow(ip)) {
          res.setHeader('retry-after', String(adEventRate.retryAfter(ip) || 60));
          return json(res, 429, { error: 'rate' });
        }
        const body = await readBody(req);
        const parsed = parseAdEvents(body, (await store.read()).settings);
        if (parsed.bad) return json(res, 400, { error: 'events' });
        if (store.ads && parsed.rows.length) await store.ads.bump(mskDay(Date.now()), parsed.rows);
        return json(res, 200, { ok: true, accepted: parsed.rows.length, dropped: parsed.dropped });
      }
      if (req.method === 'POST' && path === '/v1/activate') {
        const body = await readBody(req);
        const plain = normalizeCode(body.code);
        const wait = activateLimit.check(clientIp(req), plain.length === 8 ? codeHash(plain) : '');
        if (wait) {
          res.setHeader('retry-after', String(wait));
          return json(res, 429, { error: 'rate' });
        }
        // An app that sends tokens: "pair" gets refresh/access only; older apps get the opaque token as before.
        const wantPair = body.tokens === 'pair';
        if (!wantPair && !legacyOn) return json(res, 403, { error: 'app_update_required' });
        const now = Date.now();
        const result = await store.update((state) => activate(state, { code: body.code, deviceId: body.deviceId, now, legacy: !wantPair }));
        // device_limit and extra_expired are 409 like other_device (the status older apps know); only apps that ask
        // for the token pair ever get extra_expired.
        const conflict = result.error === 'other_device' || result.error === 'device_limit' || result.error === 'extra_expired';
        if (result.error) return json(res, conflict ? 409 : 403, result);
        const row = await reg.activeRowForCode(result.codeId);
        if (row) await noteSeen(row.id, clientIp(req), true);
        if (row) await noteName(row.id, body.name);
        if (!wantPair) return json(res, 200, { token: result.token, paidUntil: result.paidUntil });
        if (!row) return json(res, 403, { error: 'revoked' });
        return json(res, 200, { ...(await reg.issuePair(await secret(), row, now)).pair, paidUntil: result.paidUntil });
      }
      if (req.method === 'POST' && path === '/v1/token/refresh') {
        const wait = tokenLimit.check(clientIp(req), '');
        if (wait) {
          res.setHeader('retry-after', String(wait));
          return json(res, 429, { error: 'rate' });
        }
        const body = await readBody(req);
        const deviceId = String(req.headers['x-device-id'] || body.deviceId || '');
        const out = await reg.refreshPair(await secret(), { refreshToken: body.refreshToken, deviceId, now: Date.now() });
        if (out.clone && out.cloneLog) await markClone(out.row);
        if (out.error) return json(res, 401, { error: out.error });
        await noteSeen(out.row.id, clientIp(req), false);
        if (!out.clone) await noteName(out.row.id, body.name);
        return json(res, 200, { ...out.pair, paidUntil: paidUntilOf((await store.read()), out.row) });
      }
      if (req.method === 'POST' && path === '/v1/token/upgrade') {
        const wait = tokenLimit.check(clientIp(req), '');
        if (wait) {
          res.setHeader('retry-after', String(wait));
          return json(res, 429, { error: 'rate' });
        }
        const body = await readBody(req);
        const deviceId = String(req.headers['x-device-id'] || body.deviceId || '');
        const token = bearer(req);
        if (!token || isAccessToken(token)) return json(res, 401, { error: 'bad_token' });
        const now = Date.now();
        const up = await store.update((state) => legacyUpgrade(state, { token, deviceId, now }));
        if (up.error) return json(res, 401, { error: up.error });
        const row = await reg.activeRowForCode(up.codeId);
        if (!row || row.device_id !== deviceId) return json(res, 401, { error: 'revoked' });
        const pair = await reg.upgradePair(await secret(), { row, now, again: up.again, since: up.since });
        await noteSeen(row.id, clientIp(req), false);
        await noteName(row.id, body.name);
        return json(res, 200, { ...pair, paidUntil: paidUntilOf((await store.read()), row) });
      }
      if (req.method === 'POST' && path === '/v1/link/start') {
        const body = await readBody(req);
        const bodyDevice = String(body.deviceId || '');
        const headerDevice = String(req.headers['x-device-id'] || '');
        if (bodyDevice && headerDevice && bodyDevice !== headerDevice) return json(res, 400, { error: 'bad_device' });
        const deviceId = bodyDevice || headerDevice;
        const wait = claimLimit.check(clientIp(req), deviceId);
        if (wait) {
          res.setHeader('retry-after', String(wait));
          return json(res, 429, { error: 'rate' });
        }
        const result = await store.update((state) => startDeviceLink(state, { deviceId, now: Date.now() }));
        if (result.error === 'too_many_pending') {
          res.setHeader('retry-after', '60');
          return json(res, 429, { error: 'rate' });
        }
        if (result.error) return json(res, 400, result);
        const state = (await store.read());
        const deepLink = botDeepLink(state.settings, 'link_' + result.token);
        return json(res, 200, { token: result.token, deepLink, expiresAt: result.expiresAt });
      }
      if (req.method === 'POST' && path === '/v1/link/claim') {
        // The bot stored this device on the account. A telegramId in the body is ignored.
        const body = await readBody(req);
        const deviceId = String(req.headers['x-device-id'] || body.deviceId || '');
        const wait = claimLimit.check(clientIp(req), deviceId);
        if (wait) {
          res.setHeader('retry-after', String(wait));
          return json(res, 429, { error: 'rate' });
        }
        const now = Date.now();
        const result = await store.update((state) => claimLinkedDevice(state, { deviceId, now }));
        if (result.error === 'not_linked') return json(res, 404, { error: 'not_linked' });
        if (result.error === 'no_subscription') return json(res, 403, { error: 'no_subscription' });
        if (result.error === 'bad_device') return json(res, 400, { error: 'bad_device' });
        const conflict = result.error === 'device_limit' || result.error === 'extra_expired';
        if (result.error) return json(res, conflict ? 409 : 403, { error: result.error });
        const row = await reg.activeRowForCode(result.codeId);
        if (row) await noteSeen(row.id, clientIp(req), true);
        if (row) await noteName(row.id, body.name);
        if (!row) return json(res, 403, { error: 'revoked' });
        return json(res, 200, { ...(await reg.issuePair(await secret(), row, now)).pair, paidUntil: result.paidUntil });
      }
      if (req.method === 'POST' && path === '/v1/link/clear') {
        const body = await readBody(req);
        const deviceId = String(req.headers['x-device-id'] || body.deviceId || '');
        const token = bearer(req);
        // A token that is sent must belong to this device. A paid-up session is not needed to unlink,
        // so an expired subscription still matches on the session itself.
        if (token) {
          const caller = await deviceCaller((await store.read()), token, deviceId, Date.now());
          if (!caller || caller.error) return json(res, 401, { error: (caller && caller.error) || 'bad_token' });
        }
        if (!token && strictLinkClear) return json(res, 401, { error: 'token_required' });
        const result = await store.update((state) => unlinkDeviceTelegram(state, { deviceId, now: Date.now() }));
        if (result.error) return json(res, result.error === 'not_linked' ? 404 : 400, result);
        return json(res, 200, result);
      }
      if (req.method === 'POST' && path === '/v1/pay/crypto') {
        const body = await readBody(req);
        const device = String(req.headers['x-device-id'] || '');
        const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const rateKey = device || clientIp(req);
        if (!cryptoPayRate.allow(rateKey)) {
          res.setHeader('retry-after', String(cryptoPayRate.retryAfter(rateKey) || 60));
          return json(res, 429, { error: 'rate' });
        }
        const state = await store.read();
        const now = Date.now();
        const caller = await deviceCaller(state, token, device, now);
        if (!caller || caller.error) return json(res, 401, { error: (caller && caller.error) || 'bad_token' });
        const own = state.subscriptions.find((s) => s.id === caller.code.subscriptionId);
        const account = own ? state.accounts.find((a) => a.id === own.accountId) : null;
        if (!own || !account) return json(res, 403, { error: 'no_subscription' });
        const country = countryCode(req.headers['cf-ipcountry']);
        if (country && account.country !== country) {
          await store.update((cur) => ({ state: rememberCountry(cur, account.id, country) }));
        }
        const live = state.settings.cryptoNonRu === true ? country : country || account.country || '';
        if (!cryptoOffered(state.settings, live)) {
          return json(res, 403, { error: state.settings.cryptoEnabled === true ? 'country' : 'disabled' });
        }
        const want = String((body && body.asset) || '').trim().toUpperCase();
        const assets = want ? [want] : ['USDT', 'TON', 'BTC'];
        const links = [];
        for (let i = 0; i < assets.length; i++) {
          const asset = assets[i];
          const quoted = await store.update((cur) => {
            const out = quotePurchase(cur, {
              kind: 'sub',
              accountId: account.id,
              subscriptionId: own.id,
              now,
              method: 'crypto',
              asset,
            });
            return { state: out.state, result: out.result };
          });
          if (!quoted || quoted.error || !quoted.id) continue;
          const issued = await ensureCryptoLink(store, quoted.id, net);
          if (issued && (issued.webUrl || issued.url)) {
            links.push({
              asset: issued.asset || asset,
              amount: issued.amount || quoted.payAmount || '',
              url: issued.url || issued.webUrl,
              webUrl: issued.webUrl || issued.url,
            });
          }
        }
        if (!links.length) return json(res, 503, { error: 'down' });
        return json(res, 200, { links });
      }
      if (req.method === 'GET' && path === '/v1/thanks') {
        if (!thanksRate.allow(clientIp(req))) {
          res.setHeader('retry-after', String(thanksRate.retryAfter(clientIp(req)) || 60));
          return json(res, 429, { error: 'rate' });
        }
        return json(res, 200, publicThanks(await store.read()));
      }
      if (req.method === 'POST' && path === '/v1/auto-renew') {
        if (readOnly) return json(res, 503, { error: 'readonly' });
        const device = String(req.headers['x-device-id'] || '');
        const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        if (!token) return json(res, 401, { error: 'bad_token' });
        const body = await readBody(req);
        const on = !!(body && (body.on === true || body.on === 'true'));
        const cur = await store.read();
        const caller = await deviceCaller(cur, token, device, Date.now());
        if (!caller || caller.error) return json(res, 401, { error: (caller && caller.error) || 'bad_token' });
        const own = caller.code ? cur.subscriptions.find((s) => s.id === caller.code.subscriptionId) : null;
        if (!own) return json(res, 404, { error: 'not_linked' });
        const out = await store.update((row) => {
          const next = setAutoRenew(row, own.accountId, on);
          return { state: next.state, result: next.result };
        });
        if (!out || out.error) return json(res, 404, { error: 'not_linked' });
        return json(res, 200, out);
      }
      if (req.method === 'GET' && path === '/v1/me') {
        const device = String(req.headers['x-device-id'] || url.searchParams.get('deviceId') || '');
        const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        let state = (await store.read());
        const now = Date.now();
        let account = null;
        let paidUntil = 0;
        if (token) {
          // The token only has to belong to this device: an expired or over-limit phone still learns its status.
          const caller = await deviceCaller(state, token, device, now);
          // A bad access token is 401 (refresh it); an unknown legacy token falls back to the deviceId as before.
          if (caller && caller.error) return json(res, 401, { error: caller.error });
          const row = caller ? caller.code : null;
          const own = row ? state.subscriptions.find((s) => s.id === row.subscriptionId) : null;
          if (caller) await noteSeen(caller.rowId, clientIp(req), false);
          if (own) {
            account = state.accounts.find((a) => a.id === own.accountId) || null;
            paidUntil = own.paidUntil;
          }
        }
        const viaToken = !!account;
        if (!account) account = accountByDevice(state, device);
        if (!account) return json(res, 404, { error: 'not_linked' });
        const seenCountry = countryCode(req.headers['cf-ipcountry']);
        // Optional. A read-only cutover must still answer /v1/me.
        const countryDirty = !readOnly && seenCountry && account.country !== seenCountry;
        let referralMessages = [];
        if (!readOnly && (settleReferrals(state, now).state !== state || countryDirty)) {
          const accountId = account.id;
          const next = await store.update((cur) => {
            let merged = settleReferrals(cur, now).state;
            if (!readOnly && seenCountry && account.country !== seenCountry) merged = rememberCountry(merged, accountId, seenCountry);
            // Without a bot token the notices cannot be sent: leave them pending instead of clearing the flags.
            const claimed = cur.settings && cur.settings.botToken ? claimReferralNotices(merged) : { state: merged, messages: [] };
            referralMessages = claimed.messages;
            return { state: claimed.state, result: claimed.state };
          });
          if (next && next.accounts) state = next;
        }
        if (referralMessages.length && state.settings && state.settings.botToken) {
          const failed = await sendReferralNotices(store, state.settings.botToken, referralMessages, net);
          if (failed.length) await store.update((cur) => ({ state: restoreReferralNotices(cur, failed) }));
        }
        const view = subscriptionView(state, account.id, now);
        // A bound phone over the current device limit (an extra slot was not renewed) has no access.
        const mine = deviceAccess(state, device, now);
        const overLimit = !!(mine && mine.overLimit && view && mine.subscription.id === view.id);
        const isActive = (view ? view.active : false) && !overLimit;
        const telegramId = telegramForDevice(account, device);
        return json(res, 200, {
          telegramId,
          linked: !!telegramId,
          paidUntil: view ? view.paidUntil : paidUntil,
          active: isActive,
          inGrace: !!(view && view.inGrace) && !overLimit,
          accessUntil: view ? view.accessUntil : 0,
          overLimit,
          deviceLimit: view ? view.deviceLimit : 0,
          extraSlots: view ? view.extraSlots : 0,
          extraUntil: view ? view.extraUntil : 0,
          // Other devices' ids only go to a caller with a valid token; a bare deviceId gets the count via deviceLimit only.
          devices:
            view && viaToken ? view.devices.map((d) => ({ bound: d.bound, deviceId: d.bound ? (d.deviceId || '').slice(0, 8) : '' })) : [],
          sources: {
            jackett: isActive && sourceEnabled(state.settings, 'jackett') && !!state.settings.jackettUrl && !!state.settings.jackettApiKey,
            jacred: isActive && sourceEnabled(state.settings, 'jacred') && !!state.settings.jacredUrl && !!state.settings.jacredApiKey,
            bitmagnet: isActive && sourceEnabled(state.settings, 'bitmagnet') && !!state.settings.bitmagnetUrl,
          },
          // The monitoring list is stored on the phone only, so this is the cap that app enforces. 0: no cap.
          // Apps already released ignore the field and keep their own check.
          monitorMax: monitorMaxFor(isActive),
          sync: { audience: syncAudience(state.settings), allowed: maySync(state.settings, isActive), v2: env.BILLING_SYNC_V2 !== '0' },
          // Popular-release cache. Omitted by old servers. False until an admin turns it on.
          cache: { enabled: cacheEnabled(state.settings) },
          referral: publicReferral(state.settings && state.settings.referral, account.id, state.referralJournal, state.referralBinds || []),
          supporter: accountSupported(state, account.id),
          bill: phoneBill(state, account.id, now),
        });
      }
      if ((req.method === 'GET' || req.method === 'POST') && path === '/v1/progress') {
        // Same device token as /v1/me. The row is the account's, so another signed-in device can continue.
        // The device id is stored and compared here. It is not returned.
        const device = String(req.headers['x-device-id'] || '');
        const token = bearer(req);
        if (!token) return json(res, 401, { error: 'bad_token' });
        if (!playback) return json(res, 503, { error: 'unavailable' });
        const state = await store.read();
        const caller = await deviceCaller(state, token, device, Date.now());
        if (!caller || caller.error) return json(res, 401, { error: (caller && caller.error) || 'bad_token' });
        const sub = state.subscriptions.find((s) => s.id === caller.code.subscriptionId);
        const accountId = sub && sub.accountId ? String(sub.accountId) : '';
        if (!accountId) return json(res, 404, { error: 'not_linked' });
        const rateKey = (device || String(caller.rowId || '')).slice(0, 64);
        if (!progressRate.allow(rateKey)) {
          const wait = String(progressRate.retryAfter(rateKey) || 1);
          res.setHeader('retry-after', wait);
          return json(res, 429, { error: 'rate' });
        }
        if (req.method === 'GET') {
          const q = parseProgressQuery(url.searchParams);
          if (q.error) return json(res, 400, q);
          const row = await playback.load(accountId, q.titleKey, q.episodeKey);
          if (!row || !row.positionSec) return json(res, 404, { error: 'none' });
          return json(res, 200, {
            positionSec: row.positionSec,
            durationSec: row.durationSec,
            updatedAt: row.updatedAt,
            label: row.label,
            title: row.title,
            episodeKey: row.episodeKey,
            otherDevice: !!row.deviceId && row.deviceId !== device,
          });
        }
        const body = await readBody(req);
        const parsed = parseProgressBody(body);
        if (parsed.error) return json(res, 400, parsed);
        await playback.save(accountId, { ...parsed, deviceId: device }, Date.now());
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && path === '/v1/sync/devices') {
        const device = String(req.headers['x-device-id'] || '');
        const token = bearer(req);
        if (!token) return json(res, 401, { error: 'bad_token' });
        if (!syncDb || !syncDb.devices) return json(res, 503, { error: 'unavailable' });
        const state = await store.read();
        const caller = await deviceCaller(state, token, device, Date.now());
        if (!caller || caller.error) return json(res, 401, { error: (caller && caller.error) || 'bad_token' });
        const sub = state.subscriptions.find((s) => s.id === caller.code.subscriptionId);
        const accountId = sub && sub.accountId ? String(sub.accountId) : '';
        if (!accountId) return json(res, 404, { error: 'not_linked' });
        const view = subscriptionView(state, accountId, Date.now());
        if (!maySync(state.settings, !!(view && view.active))) return json(res, 403, { error: 'subscribers_only' });
        const rows = await syncDb.devices(accountId);
        const names = {};
        const subs = state.subscriptions.filter((s) => s.accountId === accountId);
        for (let i = 0; i < subs.length; i++) {
          try {
            const list = await store.registry.listDevices(subs[i].id);
            for (let j = 0; j < list.length; j++) {
              const row = list[j];
              if (row && row.device_id) names[row.device_id] = String(row.name || '');
            }
          } catch (e) {
            /* a missing name does not hide the device */
          }
        }
        const devices = [];
        for (let i = 0; i < rows.length; i++) {
          devices.push({
            id: rows[i].id,
            name: names[rows[i].id] || '',
            lastAt: rows[i].lastAt,
            self: rows[i].id === device,
          });
        }
        return json(res, 200, { ok: true, devices: devices });
      }
      if (req.method === 'POST' && path === '/v1/sync') {
        const device = String(req.headers['x-device-id'] || '');
        const token = bearer(req);
        if (!syncDb) return json(res, 503, { error: 'unavailable' });
        const access = await authorizeSync(token, device);
        if (access.error) return json(res, access.status, { error: access.error });
        const accountId = access.accountId;
        const body = await readBody(req);
        const parsed = parseSyncBody(body);
        if (parsed.error) return json(res, 400, { error: parsed.error });
        const stamped = [];
        for (let i = 0; i < parsed.records.length; i++) {
          const row = parsed.records[i];
          const stampedRow = { ...row, deviceId: device || row.deviceId };
          stamped.push({ ...stampedRow, mutationId: legacyMutationId(stampedRow) });
        }
        if (syncV2Db) {
          try {
            await syncV2Db.mutate(accountId, device, stamped, Date.now(), { ackExpired: true });
          } catch (error) {
            // the account was deleted between the token check and the body read
            if (error && error.code === 'account_gone') return json(res, 401, { error: 'revoked' });
            throw error;
          }
        } else {
          await syncDb.push(accountId, stamped);
        }
        if (syncDb.seen) await syncDb.seen(accountId, device, Date.now());
        const records = await syncDb.pull(accountId, parsed.since);
        let nextSeq = parsed.since;
        for (let i = 0; i < records.length; i++) if (records[i].seq > nextSeq) nextSeq = records[i].seq;
        return json(res, 200, { ok: true, records, nextSeq, serverTime: Date.now() });
      }
      if (req.method === 'POST' && path === '/v2/sync') {
        const device = String(req.headers['x-device-id'] || '');
        const token = bearer(req);
        if (!syncDb || !syncV2Db) return json(res, 503, { error: 'unavailable' });
        const access = await authorizeSync(token, device);
        if (access.error) return json(res, access.status, { error: access.error });
        const accountId = access.accountId;
        const body = await readBody(req);
        const parsed = parseSyncV2Body(body);
        if (parsed.error) return json(res, 400, { error: parsed.error });
        let ack;
        try {
          ack = await syncV2Db.mutate(accountId, device, parsed.records, Date.now());
        } catch (error) {
          if (error && error.code === 'mutation_expired') return json(res, 409, { error: 'mutation_expired' });
          // the account was deleted while this request waited for its body: the token has no owner now
          if (error && error.code === 'account_gone') return json(res, 401, { error: 'revoked' });
          throw error;
        }
        if (syncDb.seen) await syncDb.seen(accountId, device, Date.now());
        const records = await syncV2Db.pull(accountId, parsed.since);
        let nextRevision = parsed.since;
        for (let i = 0; i < records.length; i++) if (records[i].revision > nextRevision) nextRevision = records[i].revision;
        return json(res, 200, { ok: true, records, nextRevision, ack, serverTime: Date.now() });
      }
      if ((req.method === 'GET' || req.method === 'POST') && path === '/v2/sync/presence') {
        const cors = browserReadCors(path);
        for (const [name, value] of Object.entries(cors)) res.setHeader(name, value);
        const device = String(req.headers['x-device-id'] || '');
        const access = await authorizeSync(bearer(req), device);
        if (access.error) return json(res, access.status, { error: access.error });
        const accountId = access.accountId;
        if (req.method === 'POST') {
          if (readOnly) return json(res, 503, { error: 'read_only' });
          const body = await readBody(req);
          if (body.presence === null) {
            if (!Number.isSafeInteger(body.sessionSeq) || body.sessionSeq <= 0) return json(res, 400, { error: 'bad_presence' });
            presenceDb.clear(accountId, device, body.sessionSeq);
          } else {
            const parsed = parsePresenceInput(body.presence);
            if (parsed.error) return json(res, 400, { error: parsed.error });
            presenceDb.put(accountId, device, parsed);
          }
        }
        return json(res, 200, { ok: true, presences: presenceDb.list(accountId), serverTime: Date.now() });
      }
      if (req.method === 'GET' && path === '/v1/dht-peers') {
        // Same device token as /v1/me. A paid subscription is not required: the button is on every release.
        // No noteSeen: a tap must not write the device row. Peer addresses stay on the sidecar.
        // Every response is one log line: status and duration. The token and the infohash are not logged.
        await readyDhtStats();
        const started = Date.now();
        const device = String(req.headers['x-device-id'] || '');
        let logged = false;
        const finish = (status, value) => {
          if (!logged) {
            logged = true;
            const ms = Date.now() - started;
            process.stderr.write(formatDhtLog(status, ms, device));
            const peers = value && typeof value.peers === 'number' ? value.peers : 0;
            const reason = value && typeof value.error === 'string' ? value.error : '';
            noteDhtRequest({ status, ms, peers, reason });
          }
          return json(res, status, value);
        };
        try {
          const token = bearer(req);
          if (!token) return finish(401, { error: 'bad_token' });
          const state = await store.read();
          const caller = await deviceCaller(state, token, device, Date.now());
          if (!caller || caller.error) return finish(401, { error: (caller && caller.error) || 'bad_token' });
          const hash = url.searchParams.get('infohash');
          const cfg = dhtConfig(env);
          if (!/^[0-9a-fA-F]{40}$/.test(String(hash || '').trim())) return finish(400, { error: 'bad_infohash' });
          if (!cfg.enabled) return finish(503, { error: 'disabled' });
          const rateKey = (device || String(caller.rowId || '')).slice(0, 64);
          const gate = dhtLimiter(dhtPerMinute(state.settings, env));
          if (gate && !gate.allow(rateKey)) {
            const wait = String(gate.retryAfter(rateKey) || 1);
            res.setHeader('retry-after', wait);
            return finish(429, { error: 'rate' });
          }
          const out = await queryDhtPeers(cfg, hash, net);
          if (out.retryAfter) res.setHeader('retry-after', String(out.retryAfter));
          return finish(out.status, out.body);
        } catch (e) {
          // store.read() and deviceCaller() throw into the outer handler as 500. Log that here too.
          if (isReadOnlyError(e)) return finish(503, { error: 'read_only' });
          return finish(500, { error: 'down' });
        }
      }
      if (req.method === 'POST' && path === '/v1/seed-check') {
        // Device token, no subscription. The answer is counts only. Tracker URLs are not logged.
        const started = Date.now();
        const device = String(req.headers['x-device-id'] || '');
        let status = 500;
        let counts = null;
        try {
          const token = bearer(req);
          if (!token) {
            status = 401;
            return json(res, 401, { error: 'bad_token' });
          }
          const body = await readBody(req);
          const state = await store.read();
          const caller = await deviceCaller(state, token, device, Date.now());
          if (!caller || caller.error) {
            status = 401;
            return json(res, 401, { error: (caller && caller.error) || 'bad_token' });
          }
          const rateKey = (device || String(caller.rowId || '')).slice(0, 64);
          if (!seedRate.allow(rateKey)) {
            const wait = String(seedRate.retryAfter(rateKey) || 1);
            res.setHeader('retry-after', wait);
            status = 429;
            return json(res, 429, { error: 'rate' });
          }
          const parsed = parseSeedRequest(body);
          if (!parsed.ok) {
            status = 400;
            return json(res, 400, { error: 'bad_request' });
          }
          const cfg = dhtConfig(env);
          const out = await runSeedCheck({
            items: parsed.items,
            cache: seedCacheRead,
            gate: seedGate,
            transport: seedTransport,
            dht: seedDht(cfg),
            bitmagnet: bitmagnetFor(state.settings),
            crowd: seedCrowdCounts,
            // The app waits SEED_CHECK_TIMEOUT_MS (8 s) for the whole check: the optional bitmagnet
            // and crowd lookups may use only what scrape/DHT leave of that budget, never push the
            // answer past it.
            budgetMs: (opts && opts.seedBudgetMs) || SEED_CHECK_BUDGET_MS,
          });
          counts = out.stats;
          status = 200;
          // Interest feeds the cache job only after the feature is turned on. The answer itself stays the same.
          if (cacheRepo && cacheEnabled(state.settings)) {
            try {
              for (let i = 0; i < out.items.length; i++) {
                const it = out.items[i];
                const seeds = it.estimate ? Math.max(it.seeders || 0, it.dhtSeeds || 0) : it.seeders || 0;
                await cacheRepo.noteInterest(
                  { infohash: it.infohash, title: '', event: 'search', seeders: seeds, sizeBytes: 0 },
                  Date.now(),
                );
              }
            } catch (e) {
              /* a missed interest row must not fail the seed check */
            }
          }
          return json(res, 200, { items: out.items });
        } catch (e) {
          if (isReadOnlyError(e)) {
            status = 503;
            return json(res, 503, { error: 'read_only' });
          }
          status = 500;
          return json(res, 500, { error: 'down' });
        } finally {
          process.stderr.write(formatSeedLog(status, Date.now() - started, device, counts));
        }
      }
      if ((req.method === 'GET' && path === '/v1/watch-best') || (req.method === 'POST' && path === '/v1/watch-signals')) {
        res.setHeader('access-control-allow-origin', '*');
        if (!watchRepo) return json(res, 503, { error: 'unavailable' });
        const deviceId = String(req.headers['x-device-id'] || '');
        const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const state = await store.read();
        const now = Date.now();
        const caller = await deviceCaller(state, token, deviceId, now);
        if (!caller || caller.error) return json(res, 401, { error: (caller && caller.error) || 'bad_token' });
        const session = codeAccess(state, caller.code, now);
        if (!session) return json(res, 403, { error: denyReason(state, caller.code, now, caller.legacy) });
        const rateKey = deviceId.slice(0, 64) || String(caller.rowId || '').slice(0, 64);
        if (!watchRate.allow(rateKey)) {
          res.setHeader('retry-after', String(watchRate.retryAfter(rateKey) || 1));
          return json(res, 429, { error: 'rate' });
        }
        if (req.method === 'GET') {
          if (!watchRankEnabled(state.settings)) return json(res, 200, { infohash: '', score: 0, reason: '', voice: '' });
          const best = await watchRepo.readBest({
            titleKey: url.searchParams.get('titleKey') || '',
            season: url.searchParams.get('season') || 0,
            episode: url.searchParams.get('episode') || 0,
            deviceClass: url.searchParams.get('deviceClass') || 'phone',
          });
          return json(res, 200, best || { infohash: '', score: 0, reason: '', voice: '' });
        }
        const body = await readBody(req);
        const parsed = parseSignalBody(body);
        if (!parsed.ok) return json(res, 400, { error: 'bad_request' });
        if (!parsed.help || (!parsed.items.length && !parsed.swarm.length)) return json(res, 200, { ok: true, accepted: 0, crowd: 0 });
        const sub = state.subscriptions.find((s) => s.id === caller.code.subscriptionId);
        const accountId = sub && sub.accountId ? String(sub.accountId) : String(caller.code.id || '');
        const voter = voterHash(accountId, deviceId);
        if (!voter) return json(res, 400, { error: 'bad_request' });
        const accepted = await watchRepo.saveSignals(voter, parsed.items, now);
        // Crowd counts (phase 3): the device key is the irreversible hash of the registry device
        // row id - never the token, never a personal id. The per-device rate limit above and the
        // SQL dedup window bound the writes; only infohash + counts + timestamp land in seed_crowd.
        let crowd = 0;
        if (parsed.swarm.length && crowdRepo) {
          const deviceKey = crowdDeviceKey(caller.rowId);
          if (deviceKey) crowd = await crowdRepo.save(deviceKey, parsed.swarm, now);
        }
        return json(res, 200, { ok: true, accepted, crowd });
      }
      if (req.method === 'POST' && path === '/v1/search') {
        const started = Date.now();
        const searchLog = attachSearchLog(req, res);
        const row = { source: '-', status: 0, results: 0, indexers: null, device: '-', qlen: 0 };
        const replyJson = (status, value) => {
          row.status = status;
          return json(res, status, value);
        };
        const replyXml = (xml) => {
          row.status = 200;
          row.results = torznabItemCount(xml);
          return send(res, 200, xml, { 'content-type': 'application/xml; charset=utf-8' });
        };
        try {
          const body = await readBody(req);
          const deviceId = req.headers['x-device-id'] || (body && body.deviceId);
          const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
          row.device = deviceLogId(deviceId);
          row.qlen = String((body && body.q) || '').length;
          row.source = body && body.source === 'jacred' ? 'jacred' : body && body.source === 'bitmagnet' ? 'bitmagnet' : 'jackett';
          const state = (await store.read());
          const now = Date.now();
          const caller = await deviceCaller(state, token, deviceId, now);
          if (caller && caller.error) return replyJson(401, { error: caller.error });
          const session = caller ? codeAccess(state, caller.code, now) : null;
          if (!session) return replyJson(403, { error: caller ? denyReason(state, caller.code, now, caller.legacy) : 'expired' });
          await noteSeen(caller.rowId, clientIp(req), false);
          const source = row.source;
          if (!sourceEnabled(state.settings, source)) return replyJson(403, { error: 'disabled' });
          const rateKey = String(deviceId || token || '').slice(0, 64);
          if (!searchRate.allow(rateKey)) return replyJson(429, { error: 'rate' });
          const indexer = indexerOf(state.settings, source);
          if (!indexer.url || (source !== 'bitmagnet' && !indexer.key)) return replyJson(403, { error: 'disabled' });
          const q = String((body && body.q) || '');
          const cat = safeTorznabCat(body && body.cat);
          const cacheKey = source + '\0' + q.toLowerCase() + '\0' + cat;
          const deliver = async (xml) => {
            let out = xml;
            if (watchRepo && watchRankEnabled(state.settings)) {
              try {
                out = await rankSearchXml(watchRepo, xml, {
                  deviceClass: body && body.deviceClass === 'tv' ? 'tv' : 'phone',
                  now,
                  readOnly,
                });
              } catch (e) {
                out = xml;
              }
            }
            return replyXml(out);
          };
          const cached = searchCache.get(cacheKey);
          if (cached !== null) return await deliver(cached);
          const headers = {};
          const auth = basicAuthHeader(state.settings);
          if (auth) headers.Authorization = auth;
          // One slow indexer on /indexers/all/results used to run past the phone's 25s limit.
          // Jackett is queried per configured indexer; JacRed stays on the aggregate route.
          if (source === 'bitmagnet') {
            const found = await searchBitmagnet({
              origin: indexer.url,
              apiKey: indexer.key,
              query: q,
              cat,
              headers,
              fetchImpl: net,
              deadlineMs: jackettSearchDeadlineMs(),
            });
            if (!found.ok) return replyJson(502, { error: 'down' });
            const xml = stripJackett(found.xml, indexer.url, indexer.key, indexer.mark);
            searchCache.set(cacheKey, xml);
            return await deliver(xml);
          }
          if (source === 'jackett') {
            const found = await searchJackett({
              origin: indexer.url,
              apiKey: indexer.key,
              query: q,
              cat,
              headers,
              fetchImpl: net,
              indexerTimeoutMs: jackettIndexerTimeoutMs(),
              deadlineMs: jackettSearchDeadlineMs(),
            });
            row.indexers = found.indexers || null;
            if (!found.ok) return replyJson(502, { error: 'down' });
            const xml = stripJackett(found.xml, indexer.url, indexer.key, indexer.mark);
            searchCache.set(cacheKey, xml);
            return await deliver(xml);
          }
          const found = await searchJacRed({
            origin: indexer.url,
            apiKey: indexer.key,
            query: q,
            cat,
            headers,
            fetchImpl: net,
          });
          if (!found.ok) return replyJson(502, { error: 'down' });
          const xml = stripJackett(found.xml, indexer.url, indexer.key, indexer.mark);
          searchCache.set(cacheKey, xml);
          return await deliver(xml);
        } catch (e) {
          if (!row.status) row.status = 500;
          throw e;
        } finally {
          searchLog.arm((abort) => {
            process.stderr.write(
              formatSearchLog({
                at: new Date().toISOString(),
                source: row.source,
                status: row.status,
                ms: Date.now() - started,
                results: row.results,
                indexers: row.indexers,
                abort,
                device: row.device,
                qlen: row.qlen,
              }),
            );
          });
        }
      }
      if (req.method === 'POST' && path === '/v1/torrent') {
        const body = await readBody(req);
        const deviceId = req.headers['x-device-id'] || body.deviceId || '';
        const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        const state = (await store.read());
        const now = Date.now();
        const caller = await deviceCaller(state, token, deviceId, now);
        if (caller && caller.error) return json(res, 401, { error: caller.error });
        const session = caller ? codeAccess(state, caller.code, now) : null;
        if (!session) return json(res, 403, { error: caller ? denyReason(state, caller.code, now, caller.legacy) : 'expired' });
        await noteSeen(caller.rowId, clientIp(req), false);
        const indexer = indexerByLink(state.settings, body.link);
        if (!sourceEnabled(state.settings, indexer.name)) return json(res, 403, { error: 'disabled' });
        const remote = restoreJackett(body.link, indexer.url, indexer.key, indexer.mark);
        if (!remote) return json(res, 400, { error: 'bad_link' });
        const headers = {};
        const auth = basicAuthHeader(state.settings);
        if (auth) headers.Authorization = auth;
        const label = indexerLabel(body.link, indexer.name);
        const timeoutMs = Number(opts && opts.torrentTimeoutMs) > 0 ? Number(opts.torrentTimeoutMs) : TORRENT_TIMEOUT_MS;
        const maxBytes = Number(opts && opts.torrentMaxBytes) > 0 ? Number(opts.torrentMaxBytes) : TORRENT_MAX_BYTES;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const upstream = await fetchDownload(net, remote, headers, controller.signal, opts && opts.downloadLookup, opts && opts.downloadRequest);
          process.stderr.write('torrent upstream status=' + upstream.status + ' indexer=' + label + ' kind=' + upstream.kind + '\n');
          if (upstream.kind === 'magnet') return json(res, 200, { magnet: upstream.magnet });
          // A 401/403 here is Jackett or JacRed rejecting the download, not an expired phone session.
          // The app reads 401/403 as «Подписка закончилась»; 502 upstream is «не отдал файл раздачи».
          if (upstream.status === 401 || upstream.status === 403) return json(res, 502, { error: 'upstream' });
          const buf = await readDownloadBody(upstream.res, maxBytes);
          return send(res, upstream.status, buf, { 'content-type': 'application/octet-stream' });
        } catch (e) {
          const aborted = e && (e.name === 'AbortError' || e.code === 'ABORT_ERR' || e.code === 20);
          const code = aborted ? 'timeout' : e && (e.code === 'too_large' || e.code === 'bad_redirect') ? e.code : 'down';
          process.stderr.write('torrent upstream status=' + code + ' indexer=' + label + '\n');
          return json(res, 502, { error: code });
        } finally {
          clearTimeout(timer);
          controller.abort();
        }
      }
      if (req.method === 'POST' && path === '/v1/crypto-pay') {
        const raw = await readBody(req, JSON_BODY_LIMIT_BYTES, true);
        const state = await store.read();
        const now = Date.now();
        const header = req.headers['crypto-pay-api-signature'] || '';
        const signatureMode = cryptoPaySignatureMode(raw, header, state.settings);
        if (signatureMode === 'inactive') {
          let operationId = '';
          try {
            const parsed = JSON.parse(raw || '{}');
            const paidOther = paidInvoice(parsed);
            if (paidOther) operationId = 'crypto:' + paidOther.invoiceId;
          } catch (e) {
            operationId = '';
          }
          await store.update((cur) => ({
            state: logWebhook(cur, { kind: 'ignored', operationId, label: '', amount: '', at: now }),
          }));
          process.stderr.write('crypto pay ignored inactive mode\n');
          return send(res, 200, 'ok');
        }
        if (signatureMode !== 'active') {
          await store.update((cur) => ({
            state: logWebhook(cur, { kind: 'bad_signature', operationId: '', label: '', amount: '', at: now }),
          }));
          process.stderr.write('crypto pay bad signature\n');
          return send(res, 400, 'bad signature');
        }
        let body = null;
        try {
          body = JSON.parse(raw || '{}');
        } catch (e) {
          return send(res, 400, 'bad json');
        }
        const paid = paidInvoice(body);
        if (!paid) return send(res, 200, 'ok');
        const applied = await store.update((cur) =>
          settleMoney(cur, {
            operationId: 'crypto:' + paid.invoiceId,
            label: paid.payload,
            amount: paid.paidAmount,
            currency: paid.asset,
            now,
            cryptoTestnet: state.settings.cryptoTestnet === true,
          }),
        );
        const freshPay = await store.read();
        if (applied.kind === 'donate') {
          await finishDonate(freshPay, applied, net, store);
          return send(res, 200, 'ok');
        }
        if (!applied.duplicate && !applied.error) {
          try {
            await tellPayment(freshPay, applied, net, store);
            await flushReferralNotices(store, net);
          } catch (e) {
            /* the payment is stored either way */
          }
        }
        if (!applied.duplicate && adminNotifyEnabled(freshPay.settings)) {
          await notifyAdmins(
            freshPay,
            paymentAdminNotices(freshPay.settings, {
              ok: !applied.error,
              pending: false,
              amount: paid.paidAmount,
              label: paid.payload,
              error: applied.error || '',
              who: paymentWho(freshPay, applied),
            }),
            net,
          );
        }
        return send(res, 200, 'ok');
      }
      if (req.method === 'POST' && path === '/v1/yoomoney') {
        const body = await readBody(req);
        const state = (await store.read());
        const now = Date.now();
        const secret = state.settings.yoomoneySecret;
        const noted = (kind) =>
          store.update((cur) => ({
            state: logWebhook(cur, {
              kind,
              operationId: body.operation_id || '',
              label: body.label || '',
              amount: body.amount || '',
              at: now,
            }),
          }));
        // Empty body is the wallet "Протестировать" button. Ack it and grant nothing.
        // test_notification is the same button when the flag is set: still no entitlement.
        // A flag that also carries sign or sha1_hash must be authentic, so a tampered body is not acked.
        if (isEmptyNotice(body) || isTestNotification(body)) {
          const signed = !!(body && (body.sign || body.sha1_hash));
          if (signed && !notificationAuthentic(body, secret)) {
            await noted('bad_signature');
            process.stderr.write('yoomoney bad signature\n');
            return send(res, 400, 'bad signature');
          }
          await noted('test');
          return send(res, 200, 'ok');
        }
        if (!notificationAuthentic(body, secret)) {
          await noted('bad_signature');
          process.stderr.write('yoomoney bad signature\n');
          return send(res, 400, 'bad signature');
        }
        // A code-protected transfer is not spendable. Ack it so the delivery stops, and do not grant.
        if (body.codepro === 'true' || body.codepro === true) {
          await noted('codepro');
          return send(res, 200, 'ok');
        }
        if (!noticeTypeOk(body.notification_type)) {
          await noted('bad_type');
          return send(res, 400, 'bad type');
        }
        const applied = await store.update((cur) =>
          settleMoney(cur, {
            operationId: body.operation_id,
            label: body.label,
            amount: body.amount,
            currency: body.currency,
            unaccepted: body.unaccepted,
            withdrawAmount: body.withdraw_amount,
            notificationType: body.notification_type,
            // `sign` is the current check. The gross (`withdraw_amount`) has to be in that notice.
            requireWithdraw: !!body.sign,
            now,
          }),
        );
        const freshPay = (await store.read());
        if (applied.kind === 'donate') {
          await finishDonate(freshPay, applied, net, store);
          return send(res, 200, 'ok');
        }
        if (!applied.duplicate && !applied.error) {
          await tellPayment(freshPay, applied, net, store);
          await flushReferralNotices(store, net);
        }
        if (applied.pending) {
          const chat = telegramOfPayment(freshPay, applied);
          if (chat) {
            try {
              const sum = String(applied.amount || '').trim();
              const copy = copyFor(freshPay, chat, { id: 'pay.pending', vars: { amount: sum ? ' ' + sum + ' ₽' : '' } });
              await sendCopied(store, freshPay.settings.botToken, chat, pendingUserText(applied.amount, copy.lang), net, {
                keyboard: mainKeyboard(copy.lang),
                copy,
              });
            } catch (e) {
              /* the payment is held either way; the notice is best effort */
            }
          }
        }
        if (!applied.duplicate) publishAdmin({ type: applied.error ? 'error' : 'payment' });
        if (!applied.duplicate && adminNotifyEnabled(freshPay.settings)) {
          await notifyAdmins(
            freshPay,
            paymentAdminNotices(freshPay.settings, {
              ok: !applied.error,
              pending: !!applied.pending,
              amount: body.amount,
              label: body.label,
              error: applied.error || '',
              who: paymentWho(freshPay, applied),
            }),
            net,
          );
        }
        return send(res, 200, 'ok');
      }
      return send(res, 404, 'not found');
    } catch (e) {
      if (e && e.code === 'BODY_TOO_LARGE') return json(res, 413, { error: 'too_large' });
      if (isReadOnlyError(e)) return json(res, 503, { error: 'read_only' });
      return json(res, 500, { error: 'down' });
    }
  };
  app.syncUpgrade = (req, socket, head) => {
    if (syncSocket) return syncSocket.handleUpgrade(req, socket, head);
    const path = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    const status = path === '/v2/sync/ws' ? 503 : 404;
    socket.end(`HTTP/1.1 ${status} ${status === 503 ? 'Service Unavailable' : 'Not Found'}\r\nConnection: close\r\n\r\n`);
  };
  app.syncClose = () => {
    if (syncSocket) syncSocket.close();
  };
  return app;
}

export function listen(file, port, fetchImpl, opts) {
  // One app for the whole process: the /v1/activate limiter lives inside createApp and
  // must keep its counters between requests. State is still read from the store per request.
  const app = createApp(file, fetchImpl, opts);
  const server = createServer(app);
  server.on('upgrade', app.syncUpgrade);
  server.on('close', app.syncClose);
  // BILLING_HOST=127.0.0.1 for host+tunnel; 0.0.0.0 inside Docker (Caddy reaches it on the compose network)
  const host = (opts && opts.host) || process.env.BILLING_HOST || '0.0.0.0';
  // Load saved DHT counters before the first request, so a restart does not serve an empty chart.
  return readyDhtStats().then(() => new Promise((resolve) => server.listen(port, host, () => resolve(server))));
}

export async function refreshMissingProfiles(file, token, net, opts) {
  const store = toStore(file);
  const timeoutMs = (opts && opts.timeoutMs) || TG_SEND_TIMEOUT_MS;
  const state = (await store.read());
  const missing = (state.accounts || [])
    .filter((a) => a.telegramId && !a.telegramUsername && !a.telegramName)
    .slice(0, 30);
  if (!missing.length) return;
  const found = [];
  for (let i = 0; i < missing.length; i++) {
    try {
      const { data } = await telegramCall(
        net,
        'https://api.telegram.org/bot' + token + '/getChat?chat_id=' + encodeURIComponent(missing[i].telegramId),
        {},
        timeoutMs,
      );
      if (!data.ok || !data.result) continue;
      const chat = data.result;
      found.push({
        telegramId: String(missing[i].telegramId),
        username: chat.username || '',
        name: [chat.first_name, chat.last_name].filter(Boolean).join(' '),
      });
    } catch (e) {
      /* one chat can fail; the rest still update */
    }
  }
  const useful = found.filter((row) => row.username || row.name);
  if (!useful.length) return;
  await store.update((latest) => {
    let next = latest;
    for (let i = 0; i < useful.length; i++) next = rememberTelegramProfile(next, useful[i], Date.now()).state;
    return { state: next };
  });
}

export async function pollBot(file, fetchImpl, opts) {
  const store = toStore(file);
  if (!botPollEnabled()) {
    process.stderr.write(botPollDisabledLine());
    return;
  }
  let offset = 0;
  // Earliest Stars payment left unconfirmed during cutover, and updates already answered in this process.
  let heldStar = 0;
  const handledUpdates = new Set();
  let sweptAt = 0;
  let servicesAt = 0;
  let ratesAt = 0;
  let serviceSnap = {};
  const legacyAlerts = opts && opts.legacyAlerts !== undefined ? !!opts.legacyAlerts : legacyAlertsOn(process.env);
  /** chatId → { kind } waiting for the next free-text reply */
  const awaiting = new Map();
  /** chatId → 'user' | 'admin' - keyboard pad for admins (users always stay on user pad) */
  const pads = new Map();
  const net = fetchImpl || fetch;
  const sleep = (opts && opts.sleep) || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const nowFn = (opts && opts.now) || (() => Date.now());
  const maxLoops = opts && opts.maxLoops ? opts.maxLoops : 0;
  // A finite poll is a test. It does not call rate hosts unless refreshRates is set.
  const refreshRates = opts && opts.refreshRates !== undefined ? !!opts.refreshRates : !maxLoops;
  const pollTimeoutMs = (opts && opts.pollTimeoutMs) || TG_POLL_TIMEOUT_MS;
  const sendTimeoutMs = (opts && opts.sendTimeoutMs) || TG_SEND_TIMEOUT_MS;
  const adminLoginOnly = !!(opts && opts.adminLoginOnly);
  const adminAuthMem = (opts && opts.adminAuthMem) || null;
  const channel = opts && opts.channel !== undefined ? String(opts.channel) : channelFromEnv(process.env);
  /** At most one stderr line a minute for failed polls; never the URL or error text (they can carry the token). */
  const pollFailed = (kind) => {
    const line = notePollError(kind, nowFn());
    if (line) process.stderr.write(line);
  };
  let loops = 0;
  for (;;) {
    if (maxLoops && loops >= maxLoops) return;
    loops += 1;
    try {
      const state = (await store.read());
      const copyRepo = botCopyRepoFor(store);
      if (copyRepo) {
        try {
          await copyRepo.warm();
        } catch (e) {
          /* a copy outage keeps the in-code texts */
        }
      }
      const token = state.settings.botToken;
      if (!token) {
        await sleep(5000);
        continue;
      }
      if (!adminLoginOnly && Date.now() - sweptAt > 10 * 60 * 1000) {
        sweptAt = Date.now();
        await refreshMissingProfiles(file, token, net, { timeoutMs: sendTimeoutMs });
      }
      // «Сервис недоступен»: off while «Мониторинг» alerts on the same probes (svc:*), see legacyAlertsOn.
      // Disk under 10% and an error spike do not call the indexers.
      if (refreshRates && !adminLoginOnly) {
        const book = normalizeRateSettings(state.settings && state.settings.rates);
        const every = book.refreshMin * 60 * 1000;
        if (!ratesAt || nowFn() - ratesAt >= every) {
          ratesAt = nowFn();
          void ensureRates(store, net, nowFn()).catch(() => {
            /* a rate host can fail; the last saved rate stays */
          });
        }
      }
      if (!adminLoginOnly && Date.now() - servicesAt > 5 * 60 * 1000) {
        servicesAt = Date.now();
        try {
          if (legacyAlerts && adminNotifyEnabled(state.settings)) {
            const probes = await probeAllServices(state.settings, net);
            await store.update((cur) => ({ state: recordProbes(cur, probes, Date.now()) }));
            publishAdmin({ type: 'source' });
            const notes = serviceDownNotices(state.settings, probes, serviceSnap);
            serviceSnap = notes.snapshot;
            await notifyAdmins(state, notes.messages, net);
          }
          if (adminNotifyEnabled(state.settings)) {
            const disk = await diskRatio(monitorEnv(process.env).diskPaths);
            const dAlert = diskAlert(serviceSnap.disk, disk && disk.ratio);
            serviceSnap = { ...serviceSnap, disk: dAlert.snapshot };
            if (dAlert.text) await notifyAdmins(state, adminBroadcast(state.settings, dAlert.text), net);
            const spike = spikeAlert(serviceSnap.spikeAt || 0, recentFailCount(state, Date.now()), Date.now());
            serviceSnap = { ...serviceSnap, spikeAt: spike.at };
            if (spike.text) await notifyAdmins(state, adminBroadcast(state.settings, spike.text), net);
          }
        } catch (e) {
          /* probe failure must not stop the bot loop */
        }
      }
      let updates = [];
      try {
        const { res, data } = await telegramCall(
          net,
          'https://api.telegram.org/bot' +
            token +
            '/getUpdates?timeout=25&offset=' +
            offset +
            '&allowed_updates=' +
            encodeURIComponent(JSON.stringify(ALLOWED_UPDATES)),
          {},
          pollTimeoutMs,
        );
        if (isGetUpdatesConflict(res, data)) {
          const noted = noteGetUpdatesConflict(state.settings, nowFn());
          if (noted.log) process.stderr.write(conflictLogLine());
          if (noted.messages.length) await notifyAdmins(state, noted.messages, net);
          await sleep(5000);
          continue;
        }
        if (!data || !data.ok) {
          pollFailed('http ' + (Number(res && res.status) || 0) + (data && data.error_code ? ' code ' + Number(data.error_code) : ''));
          await sleep(5000);
          continue;
        }
        noteBotPollOk(nowFn());
        updates = Array.isArray(data.result) ? data.result : [];
      } catch (e) {
        pollFailed(e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'timeout' : 'network');
        await sleep(5000);
        continue;
      }
      // Stars paid during cutover stay unconfirmed so the next normal poll can apply them.
      // Later messages in the same queue, including /start admin_TOKEN, are still handled.
      // The handled set exists only while a payment is held. Once Telegram has acked an update, it is dropped.
      if (!heldStar && handledUpdates.size) handledUpdates.clear();
      // pre_checkout must be answered within 10s. Do it before any sendMessage in this batch.
      // A Stars payment in this batch is not saved yet. Another checkout for that buy: label
      // would take a second charge and applyPayment would drop it as a duplicate.
      const paidLabels = new Set();
      for (let p = 0; p < updates.length; p++) {
        const paid = updates[p] && updates[p].message && updates[p].message.successful_payment;
        if (paid && paid.currency === 'XTR' && paid.invoice_payload) paidLabels.add(String(paid.invoice_payload));
      }
      const approvedLabels = new Set();
      for (let p = 0; p < updates.length; p++) {
        const early = updates[p] && updates[p].pre_checkout_query;
        if (!early) continue;
        let decision = { ok: false, error: 'Сейчас обслуживание' };
        if (!adminLoginOnly) {
          const payload = String(early.invoice_payload || '');
          if (payload && (paidLabels.has(payload) || approvedLabels.has(payload))) {
            decision = { ok: false, error: 'Этот счёт уже оплачен' };
          } else {
            try {
              const snap = await store.read();
              const payerId = early.from && early.from.id != null ? String(early.from.id) : '';
              const payerAcc = payerId ? (snap.accounts || []).find((a) => a && String(a.telegramId) === payerId) : null;
              const checkoutLang = normalizeLang(payerAcc && payerAcc.lang);
              decision = payload.indexOf('don:') === 0 ? donateStarCheckout(snap, early, checkoutLang) : starCheckoutDecision(snap, early, checkoutLang);
            } catch (e) {
              decision = { ok: false, error: 'Не получилось, попробуйте ещё раз' };
            }
            if (decision.ok && payload) approvedLabels.add(payload);
          }
        }
        const answer = { pre_checkout_query_id: early.id, ok: !!decision.ok };
        if (!decision.ok) answer.error_message = decision.error || 'Счёт не найден';
        await telegramMethod(token, 'answerPreCheckoutQuery', answer, net, sendTimeoutMs).catch(() => ({ ok: false }));
      }
      for (let i = 0; i < updates.length; i++) {
        const u = updates[i];
        if (handledUpdates.has(u.update_id)) {
          offset = heldStar || u.update_id + 1;
          continue;
        }
        const starMsg = u.message && u.message.successful_payment && u.message.successful_payment.currency === 'XTR' ? u.message.successful_payment : null;
        const starCharge = starMsg ? String(starMsg.telegram_payment_charge_id || '') : '';
        const starPayload = starMsg ? String(starMsg.invoice_payload || '') : '';
        if (adminLoginOnly && starCharge && starPayload) {
          if (!heldStar || u.update_id < heldStar) heldStar = u.update_id;
          offset = heldStar;
          continue;
        }
        if (heldStar) handledUpdates.add(u.update_id);
        offset = heldStar || u.update_id + 1;
        if (u.channel_post) {
          // the release workflow pins its post: delete Telegram's «… pinned a message» line in the OMP channel
          const notice = pinNotice(u, channel);
          if (notice) {
            const del = await telegramMethod(token, 'deleteMessage', { chat_id: notice.chatId, message_id: notice.messageId }, net, sendTimeoutMs).catch(
              () => ({ ok: false }),
            );
            // no token or error text in the log line: only that the pin notice stayed
            if (!del.ok) process.stderr.write(pinNoticeFailedLine(notice.messageId));
          }
          continue;
        }
        if (u.pre_checkout_query) continue;
        if (u.callback_query) {
          await handleCallback(file, token, u.callback_query, net, sendTimeoutMs, {
            adminLoginOnly,
            adminAuthMem,
          });
          continue;
        }
        const msg = u.message;
        if (!msg || !msg.chat) continue;
        // Groups and channels: no answer and no account.
        if (!isPrivateChat(msg.chat)) continue;
        if (msg.successful_payment && msg.successful_payment.currency === 'XTR') {
          const sp = msg.successful_payment;
          const charge = String(sp.telegram_payment_charge_id || '');
          const payload = String(sp.invoice_payload || '');
          if (charge && payload) {
            const paidAt = Date.now();
            let applied;
            try {
              applied = await store.update((cur) =>
                settleMoney(cur, {
                  operationId: 'stars:' + charge,
                  label: payload,
                  amount: String(sp.total_amount),
                  currency: 'XTR',
                  now: paidAt,
                }),
              );
            } catch (e) {
              // The write did not commit. Do not ack the update, so the next poll retries it.
              handledUpdates.delete(u.update_id);
              offset = u.update_id;
              throw e;
            }
            const freshStar = await store.read();
            if (applied.kind === 'donate') {
              await finishDonate(freshStar, applied, net, store);
              continue;
            }
            // The charge already happened: a rejected Stars payment is returned, not left on the account.
            if (!applied.duplicate && applied.error === 'amount') {
              await refundRejectedStars(store, freshStar, token, charge, net);
            }
            if (!applied.duplicate && !applied.error) {
              try {
                await tellPayment(freshStar, applied, net, store);
                await flushReferralNotices(store, net);
              } catch (e) {
                /* the payment is stored either way */
              }
            }
            if (!applied.duplicate && adminNotifyEnabled(freshStar.settings)) {
              await notifyAdmins(
                freshStar,
                paymentAdminNotices(freshStar.settings, {
                  ok: !applied.error,
                  pending: false,
                  amount: String(sp.total_amount),
                  label: payload,
                  error: applied.error || '',
                  who: paymentWho(freshStar, applied),
                }),
                net,
              );
            }
          }
          continue;
        }
        const chatId = String(msg.chat.id);
        const wait = awaiting.get(chatId) || null;
        const pad = pads.get(chatId) || null;
        const replyTo = msg.reply_to_message && msg.reply_to_message.message_id ? msg.reply_to_message.message_id : 0;
        const from = msg.from
          ? {
              username: msg.from.username || '',
              firstName: msg.from.first_name || '',
              lastName: msg.from.last_name || '',
              lang: msg.from.language_code || '',
            }
          : null;
        const text = msg.text || '';
        if (adminLoginOnly && adminAuthMem) {
          // Cutover: only /start admin_TOKEN may run; never claim a promo/unbind success without a write.
          if (parseAction(text).action !== 'admin_login') {
            try {
              const copy = copyFor(state, chatId, { id: 'error.maintenance', vars: {} });
              await sendCopied(store, token, chatId, copyText('error.maintenance', copy.lang), net, {
                timeoutMs: sendTimeoutMs,
                copy,
              });
            } catch (e) {
              /* ignore */
            }
            continue;
          }
          const out = botReply(
            { ...state, adminLogins: adminAuthMem.panelLogins() },
            { chatId, text, now: Date.now(), awaiting: wait, replyTo, from, pad, info: () => null },
          );
          adminAuthMem.replacePanelLogins(out.state.adminLogins);
          const rows = out.messages || [];
          for (let j = 0; j < rows.length; j++) {
            const row = rows[j];
            try {
              await sendCopied(store, token, row.chatId || chatId, row.text, net, {
                keyboard: row.keyboard,
                inline: row.inline,
                parseMode: row.parseMode,
                timeoutMs: sendTimeoutMs,
                copy: row.copy,
              });
            } catch (e) {
              /* ignore */
            }
          }
          continue;
        }
        let info = () => null;
        if (botNeedsDeviceInfo(text, '')) {
          const acct = accountByTelegram(state, chatId);
          info = await deviceInfoForAccount(file, state, acct && acct.id);
        }
        const replied = await store.update((cur) => {
          const out = botReply(cur, {
            chatId,
            text,
            now: Date.now(),
            awaiting: wait,
            replyTo,
            from,
            pad,
            info,
          });
          return { state: out.state, result: { messages: out.messages, pad: out.pad } };
        });
        awaiting.delete(chatId);
        if (replied && replied.pad) pads.set(chatId, replied.pad);
        const rows = replied && replied.messages ? replied.messages : replied || [];
        for (let m = 0; m < rows.length; m++) {
          const row = rows[m];
          if (row.await) awaiting.set(chatId, row.await);
          try {
            const sent = await sendBotRow(token, row, net, sendTimeoutMs, store);
            if (row.supportNotify && sent.messageId && !adminLoginOnly) {
              await store.update((cur) => ({
                state: rememberSupportReply(cur, {
                  adminChatId: row.chatId,
                  messageId: sent.messageId,
                  telegramId: row.supportNotify,
                  now: Date.now(),
                }),
              }));
            }
          } catch (e) {
            /* Telegram unreachable or timed out - keep polling */
          }
        }
      }
      // The held payment is still the first result, so Telegram returns at once. Pause instead of spinning.
      if (heldStar) await sleep(5000);
    } catch (e) {
      pollFailed('loop');
      await sleep(5000);
    }
  }
}

/** True when this bot turn shows the devices list (needs registry names / lastSeen). */
function botNeedsDeviceInfo(text, callbackData) {
  const data = String(callbackData || '');
  if (
    data.indexOf('u1:') === 0 ||
    data.indexOf('y1:') === 0 ||
    data === 'ua' ||
    data.indexOf('ya:') === 0
  ) {
    return true;
  }
  return parseAction(text).action === 'devices';
}

/**
 * (codeId) → { name, lastSeenAt } for one account's subscriptions only.
 * Avoids loading every active device on support messages and other bot turns.
 */
async function deviceInfoForAccount(file, state, accountId) {
  const empty = () => null;
  if (!accountId) return empty;
  const account = findAccount(state, accountId);
  if (!account) return empty;
  const store = toStore(file);
  const rows = new Map();
  try {
    const subs = (state.subscriptions || []).filter((s) => s.accountId === account.id);
    for (let i = 0; i < subs.length; i++) {
      const list = await store.registry.listDevices(subs[i].id);
      for (let j = 0; j < list.length; j++) {
        const row = list[j];
        if (row && row.code_id) rows.set(row.code_id, row);
      }
    }
  } catch (e) {
    /* names and lastSeen are cosmetic */
  }
  return (codeId) => {
    const row = rows.get(codeId);
    return row ? { name: String(row.name || ''), lastSeenAt: Number(row.last_seen_at) || 0 } : null;
  };
}

/**
 * One inline button press. The spinner is always answered; a confirm step removes its own buttons,
 * so a second tap on «Да» reaches the state check and is told the button is stale.
 */
export async function handleCallback(file, token, cq, net, timeoutMs, opts) {
  const store = toStore(file);
  const adminLoginOnly = !!(opts && opts.adminLoginOnly);
  const chat = cq && cq.message && cq.message.chat;
  const answer = (text) =>
    telegramMethod(token, 'answerCallbackQuery', { callback_query_id: cq.id, text: text || undefined }, net, timeoutMs).catch(() => ({ ok: false }));
  if (adminLoginOnly) {
    const data = String((cq && cq.data) || '');
    if (data.indexOf('alin:') === 0 && opts && opts.adminAuthMem) {
      const state = await store.read();
      const who = cq && cq.from ? String(cq.from.id) : '';
      const confirmed = opts.adminAuthMem.confirmPanel(state.settings, { token: data.slice('alin:'.length), telegramId: who, now: Date.now() });
      await answer(confirmed && confirmed.ok ? 'Вход подтверждён' : 'Ссылка устарела');
      return;
    }
    // Other buttons stay off in read-only mode. Admin login is the exception above.
    await answer('Сейчас обслуживание. Админ-вход - через ссылку в панели.');
    return;
  }
  if (!chat || !isPrivateChat(chat) || !cq.from || String(cq.from.id) !== String(chat.id)) {
    await answer('');
    return;
  }
  const chatId = String(chat.id);
  let out = null;
  // Amount, comment and a repeat of a frozen invoice do not call the rate hosts.
  // A quote with a still-usable cache is answered first; the refresh continues after the answer.
  // The tap waits only when that quote has no usable rate yet.
  let rateWait = 'skip';
  try {
    const rawData = String(cq.data || '');
    if (rawData.indexOf('dn:n:') === 0 || rawData.indexOf('dn:p:') === 0) {
      try {
        const peeked = await store.read();
        rateWait = donateRateWait(rawData, peeked, Date.now());
        if (rateWait === 'block') await ensureRates(store, net, Date.now());
      } catch (e) {
        /* a rate host can fail; the last saved rate still prices the invoice */
      }
    }
    const state = await store.read();
    let info = () => null;
    if (botNeedsDeviceInfo('', cq.data)) {
      const acct = accountByTelegram(state, chatId);
      info = await deviceInfoForAccount(file, state, acct && acct.id);
    }
    out = await store.update((cur) => {
      const r = botCallback(cur, {
        chatId,
        data: cq.data,
        now: Date.now(),
        info,
        lang: cq.from && cq.from.language_code,
      });
      return { state: r.state, result: { messages: r.messages, answer: r.answer, clearMarkup: r.clearMarkup } };
    });
  } catch (e) {
    await answer('Не получилось, попробуйте ещё раз.');
    return;
  }
  await answer(out.answer);
  if (out.clearMarkup && cq.message.message_id) {
    await telegramMethod(
      token,
      'editMessageReplyMarkup',
      { chat_id: chatId, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } },
      net,
      timeoutMs,
    ).catch(() => ({ ok: false }));
  }
  const rows = out.messages || [];
  for (let m = 0; m < rows.length; m++) {
    try {
      await sendBotRow(token, rows[m], net, timeoutMs, store);
    } catch (e) {
      /* Telegram unreachable or timed out - keep polling */
    }
  }
  if (rateWait === 'background') {
    void ensureRates(store, net, Date.now()).catch(() => {
      /* a rate host can fail; the answer already used the last good rate */
    });
  }
}

/**
 * Claim the reminders due at `now` (marked before sending, so a second tick or a restart does not
 * repeat them), send them, and free a claim that Telegram did not take (retried up to REMINDER_TRIES).
 * @returns {Promise<{ sent: number, failed: number }>}
 */
export async function runReminders(file, fetchImpl, now) {
  const store = toStore(file);
  const net = fetchImpl || fetch;
  const at = now || Date.now();
  const claimed = await store.update((state) => {
    if (!state.settings.botToken) return { state, result: { rows: [], messages: [], token: '' } };
    const rows = dueReminders(state, at);
    let next = state;
    const messages = [];
    for (let i = 0; i < rows.length; i++) {
      messages.push(reminderMessage(state, rows[i], at));
      next = markReminder(next, { ...rows[i], now: at });
    }
    const notes = claimReferralNotices(next);
    return { state: notes.state, result: { rows, messages, referralMessages: notes.messages, token: state.settings.botToken } };
  });
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < claimed.rows.length; i++) {
    const row = claimed.rows[i];
    const msg = claimed.messages[i];
    let ok = false;
    try {
      const out = await sendCopied(store, claimed.token, msg.chatId, msg.text, net, {
        inline: msg.inline,
        keyboard: msg.keyboard,
        parseMode: msg.parseMode,
        copy: msg.copy,
      });
      ok = out.ok;
    } catch (e) {
      ok = false;
    }
    if (ok) {
      sent += 1;
      process.stderr.write('reminder sent kind=' + row.kind + '\n');
    } else {
      failed += 1;
      process.stderr.write('reminder failed kind=' + row.kind + '\n');
      await store.update((state) => ({ state: releaseReminder(state, row) }));
    }
  }
  const extra = claimed.referralMessages || [];
  const failedNotes = await sendReferralNotices(store, claimed.token, extra, net);
  if (failedNotes.length) await store.update((state) => ({ state: restoreReferralNotices(state, failedNotes) }));
  // subscription finds for the person: same instance, same token, sendMessage only
  if (claimed.token) {
    const subsState = await store.read();
    await runSubsNotices({
      store,
      now: at,
      // paid only: a grace period must not buy a notice about new finds
      isActive: (accountId) => {
        const sub = mainSubscription(subsState, accountId);
        return !!sub && sub.paidUntil > at;
      },
      send: (chatId, text) => sendCopied(store, claimed.token, chatId, text, net, {}),
      log: (kind) => process.stderr.write('subs notice ' + kind + '\n'),
    });
  }
  return { sent, failed };
}

export const REMINDER_EVERY_MS = 10 * 60 * 1000;

/**
 * In-process reminder timer. Only the instance that polls the bot (BILLING_BOT_POLL on) sends,
 * so a standby copy of the server never duplicates a reminder. Returns a stop function.
 */
export function startReminders(file, fetchImpl, opts) {
  const env = (opts && opts.env) || process.env;
  if (!botPollEnabled(env)) {
    process.stderr.write('subscription reminders off: BILLING_BOT_POLL=0 on this instance\n');
    return () => {};
  }
  const every = (opts && opts.everyMs) || REMINDER_EVERY_MS;
  const clock = (opts && opts.now) || (() => Date.now());
  let busy = false;
  const tick = () => {
    if (busy) return;
    busy = true;
    runReminders(file, fetchImpl, clock())
      .catch(() => {
        /* a failed tick must not stop the timer */
      })
      .then(() => {
        busy = false;
      });
  };
  const first = setTimeout(tick, (opts && opts.firstMs) || 30 * 1000);
  const timer = setInterval(tick, every);
  if (first.unref) first.unref();
  if (timer.unref) timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

const RETENTION_EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * Daily log retention (src/retention.mjs) on the Postgres store. Prints counts only. Returns a stop function.
 */
export function startRetention(store, opts) {
  if (!store || typeof store.retention !== 'function') return () => {};
  const tick = () => {
    store
      .retention(Date.now())
      .then((r) => {
        const total = Object.values(r.expired).concat(Object.values(r.deleted)).reduce((a, b) => a + b, 0) + (r.adStats || 0);
        if (total) {
          process.stdout.write(
            'log retention: expired ' + JSON.stringify(r.expired) + ', deleted ' + JSON.stringify(r.deleted) + ', ad stat rows ' + (r.adStats || 0) + '\n',
          );
        }
      })
      .catch(() => process.stderr.write('log retention failed\n'));
  };
  const first = setTimeout(tick, (opts && opts.firstMs) || 5 * 60 * 1000);
  const timer = setInterval(tick, (opts && opts.everyMs) || RETENTION_EVERY_MS);
  if (first.unref) first.unref();
  if (timer.unref) timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

function envServiceDefaults() {
  return {
    jackettUrl: process.env.BILLING_JACKETT_URL || '',
    jacredUrl: process.env.BILLING_JACRED_URL || '',
    torrserverUrl: process.env.BILLING_TORRSERVER_URL || '',
    publicOrigin: process.env.BILLING_PUBLIC_ORIGIN || '',
  };
}

/** Copy service URLs from the environment. Admin passwords are not created or printed. */
export async function ensureAdmin(file) {
  const store = toStore(file);
  const state = (await store.read());
  const env = envServiceDefaults();
  const need =
    (env.jackettUrl && !state.settings.jackettUrl) ||
    (env.jacredUrl && !state.settings.jacredUrl) ||
    (env.torrserverUrl && !state.settings.torrserverUrl) ||
    (env.publicOrigin && !state.settings.publicOrigin);
  if (!need) return;
  await store.update((s) => ({
    state: {
      ...s,
      settings: {
        ...s.settings,
        jackettUrl: s.settings.jackettUrl || env.jackettUrl,
        jacredUrl: s.settings.jacredUrl || env.jacredUrl,
        torrserverUrl: s.settings.torrserverUrl || env.torrserverUrl,
        publicOrigin: s.settings.publicOrigin || env.publicOrigin,
      },
    },
  }));
}

/** «ECONNREFUSED» or the server's message; a connect failure to several addresses is an AggregateError. */
function storeErrorText(e) {
  const first = e && Array.isArray(e.errors) && e.errors.length ? e.errors[0] : e;
  const code = first && first.code ? String(first.code) : '';
  const msg = first && first.message ? String(first.message) : String(first || 'error');
  return code && msg.indexOf(code) < 0 ? code + ' ' + msg : msg;
}

const started = process.argv[1] && process.argv[1].endsWith('server.mjs');
if (started) {
  const port = Number(process.env.PORT || 8787);
  // Postgres at BILLING_DATABASE_URL (the only store).
  openStore(process.env)
    .then(async (raw) => {
      const readOnly = readOnlyMode(process.env);
      // Secrets come from .env; the database copy of each one .env sets is removed (names only in the log).
      if (!readOnly) {
        const out = await moveSecretsOutOfDb(raw, process.env);
        if (out.moved.length || out.tokenKey) {
          process.stdout.write(
            'secrets moved out of the database (now only in .env): ' + out.moved.concat(out.tokenKey ? ['token_secret'] : []).join(', ') + '\n',
          );
        }
      }
      const store = withEnvSecrets(raw, process.env);
      if (!readOnly) await ensureAdmin(store);
      const cfg = backupConfig(process.env);
      // Dumps read the database only, so they run in read-only mode too.
      // A stale or failed backup is told to the admins in Telegram once (and once when it is fine again),
      // unless «Мониторинг» already alerts on it (check backup, see legacyAlertsOn).
      const pgBackups = cfg
        ? startPgBackups(
            cfg,
            async () => (await store.read()).settings,
            legacyAlertsOn(process.env)
              ? {
                  onAlert: async (text) => {
                    const st = await store.read();
                    await notifyAdmins(st, adminBroadcast(st.settings, text), fetch);
                  },
                }
              : {},
          )
        : null;
      // Shared with HTTP login routes so Telegram confirm and browser poll see the same pending tokens.
      const consumedPath = adminAuthConsumedPath(process.env);
      if (!readOnly && consumedPath) {
        // Leaving cutover: move redeemed CLI hashes from the side file into Postgres.
        await flushCliConsumedToStore(store, consumedPath);
      }
      const adminAuthMem = readOnly ? createAdminAuthMemory({ consumedPath }) : null;
      // «Мониторинг»: scheduled only on the instance that polls the bot (no doubled alerts), never read-only.
      const monitor = monitorFor(store, { env: process.env, backups: pgBackups, readOnly });
      // seedRefresh: the background re-scrape of popular hashes runs on this instance (PG, not read-only).
      await listen(store, port, undefined, { readOnly, pgBackups, adminAuthMem, monitor, seedRefresh: true });
      // Docker stop is SIGTERM. Write the DHT counters before exit; do not wait forever.
      let dhtStopping = false;
      const stopDht = () => {
        if (dhtStopping) return;
        dhtStopping = true;
        shutdownDhtStats(2000).then(
          () => process.exit(0),
          () => process.exit(0),
        );
      };
      process.on('SIGTERM', stopDht);
      process.on('SIGINT', stopDht);
      if (monitor && monitorEnabled(process.env) && botPollEnabled(process.env)) monitor.start();
      else if (monitor) process.stderr.write('monitor schedule off on this instance (BILLING_MONITOR=0 or BILLING_BOT_POLL=0); manual checks still work\n');
      // Legacy alerts already probe the indexers. Otherwise record samples here so the dashboard
      // success rate still moves while «Мониторинг» owns the Telegram alerts.
      if (!readOnly && !legacyAlertsOn(process.env)) {
        const sampleSources = async () => {
          try {
            const st = await store.read();
            const probes = await probeAllServices(st.settings, fetch);
            await store.update((cur) => ({ state: recordProbes(cur, probes, Date.now()) }));
            publishAdmin({ type: 'source' });
          } catch (e) {
            /* a failed probe must not stop billing */
          }
        };
        const sampleTimer = setInterval(() => void sampleSources(), 5 * 60 * 1000);
        if (sampleTimer.unref) sampleTimer.unref();
      }
      process.stdout.write(
        'billing listening on ' + port + ' (store: ' + store.engine + ')' + (readOnly ? ' READ-ONLY' : '') + (pgBackups ? ' pg backups on' : '') + '\n',
      );
      if (readOnly) {
        // Only admin panel login confirms: no reminders, retention, or other writes.
        pollBot(store, undefined, { adminLoginOnly: true, adminAuthMem });
        return;
      }
      pollBot(store);
      startReminders(store);
      startRetention(store);
      if (typeof store.query === 'function') {
        const watchRepo = createWatchRepo(store);
        const cacheRepo = createCacheRepo((sql, params) => store.query(sql, params));
        startWatchFollow(watchRepo, cacheRepo, async () => (await store.read()).settings);
      }
    })
    .catch((e) => {
      // Never the connection string: the error code and message only (pg puts no password in them).
      process.stderr.write('billing store failed to open: ' + storeErrorText(e) + '\n');
      process.exit(1);
    });
}
