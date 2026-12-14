// A subscription the person wants announced in Telegram sends its new finds to billing; the bot then writes
// them (ops/billing/src/subsNotify.mjs). The check itself runs here, on the device, so this is the only place
// that knows what was new. Reporting never blocks or breaks a check: it is fire and forget, and a device that
// is offline simply misses that one batch (the next check reports its own new finds).
import { billingPost } from '../billing/client';
import { withDeviceToken } from '../billing/tokens';
import { loadJson, saveJson } from '../store/storage';
import type { SourceContext } from '../sources/types';
import type { Finding, Subscription } from './types';

const HASH = /^[0-9a-f]{40}$/;
/** The same ceiling the billing queue keeps per account. */
export const REPORT_MAX = 40;

function rows(findings: Finding[]) {
  const out: { [k: string]: string | number }[] = [];
  for (let i = 0; i < findings.length && out.length < REPORT_MAX; i++) {
    const f = findings[i];
    const r = (f && f.result) || ({} as Finding['result']);
    const hash = String(r.hash || r.Hash || '').toLowerCase();
    const title = String(r.Title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/ {2,}/g, ' ').trim();
    // no 40 hex infohash - billing drops the row anyway, so do not carry it over the wire
    if (!HASH.test(hash) || !title) continue;
    const row: { [k: string]: string | number } = { infohash: hash, title: title.slice(0, 200) };
    // the release label lives in the title (SourceResult has no quality field of its own)
    const size = Number(r.sizeBytes);
    if (isFinite(size) && size > 0) row.size = Math.trunc(size);
    const seed = Number(r.Seed);
    if (isFinite(seed) && seed >= 0) row.seeders = Math.trunc(seed);
    const at = Number(f.at);
    if (isFinite(at) && at > 0) row.at = Math.trunc(at);
    out.push(row);
  }
  return out;
}

/** The JSON body for billing, or null when there is nothing to announce. */
export function buildReport(sub: Subscription, findings: Finding[]): string | null {
  if (!sub || sub.notifyTelegram !== true) return null;
  const items = rows(findings || []);
  if (!items.length) return null;
  return JSON.stringify({
    subscriptionId: String(sub.id || '').slice(0, 64),
    notifyTelegram: true,
    query: String(sub.query || '').slice(0, 120),
    items: items,
  });
}

/** A sender answers either with an HTTP status or with an ok flag (the phone wrapper may do either). */
type Send = (ctx: SourceContext, body: { [key: string]: string }) => Promise<{ status?: number; ok?: unknown }>;

const liveSend: Send = (ctx, body) =>
  withDeviceToken(ctx, (headers) => billingPost(ctx, '/v1/subs/findings', body, { headers, timeoutMs: 12000 }));

let sender: Send = liveSend;

/** Replaces the transport (tests, and a worker that owns its own HTTP); null restores the real one. */
export function setSubsReportSender(fn: Send | null): void {
  sender = fn || liveSend;
}

/**
 * Tells billing that this subscription no longer wants notices (switch off, or the subscription deleted),
 * so finds queued for it are dropped instead of being announced later. Best effort, like the report.
 */
export function reportSubscriptionOff(ctx: SourceContext, subId: string, send?: Send): Promise<boolean> {
  if (!subId) return Promise.resolve(false);
  const payload = JSON.stringify({ subscriptionId: String(subId).slice(0, 64), notifyTelegram: false, items: [] });
  try {
    return Promise.resolve((send || sender)(ctx, { payload })).then(
      (res) => !!(res && (res.ok === true || res.status === 200)),
      () => false,
    );
  } catch (e) {
    return Promise.resolve(false);
  }
}

/**
 * Posts the new finds of one subscription. Resolves to whether billing took them; never rejects and never
 * throws, because a check must not fail because of a notice. What billing did not take is queued (queue below)
 * and sent again on a later cycle - before, a device that was offline during a check lost that batch for good:
 * the finds are already marked seen on the phone, so the next check has nothing new to report.
 */
export function reportFindings(ctx: SourceContext, sub: Subscription, findings: Finding[], send?: Send): Promise<boolean> {
  const payload = buildReport(sub, findings);
  if (!payload) return Promise.resolve(false);
  return sendOrQueue(ctx, payload, send);
}

const QUEUE_KEY = 'tsp.subsReportQueue';
const STATE_KEY = 'tsp.subsReportState';
/** Batches kept for a later cycle; older ones are dropped, the newest win. */
export const QUEUE_MAX = 20;

function queued(): string[] {
  const raw = loadJson<unknown>(QUEUE_KEY, [], Array.isArray);
  return Array.isArray(raw) ? raw.filter((s) => typeof s === 'string' && s) : [];
}

function saveQueue(list: string[]): void {
  saveJson(QUEUE_KEY, list.slice(-QUEUE_MAX));
}

function itemsWaiting(): number {
  return queued().reduce((sum, payload) => sum + itemsOf(payload), 0);
}

/** How the last delivery attempt went, for the account screen: sent, failed, and what is still waiting. */
export interface ReportState {
  at: number;
  ok: boolean;
  n: number;
  /** Releases still waiting for a cycle that reaches the server. */
  queued: number;
}

export function lastReportState(): ReportState | null {
  const raw = loadJson<unknown>(STATE_KEY, null, (v) => !!v && typeof v === 'object' && !Array.isArray(v));
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as { at?: unknown; ok?: unknown; n?: unknown };
  if (typeof v.at !== 'number' || !isFinite(v.at) || v.at <= 0 || typeof v.ok !== 'boolean') return null;
  return { at: v.at, ok: v.ok, n: typeof v.n === 'number' && isFinite(v.n) && v.n > 0 ? Math.round(v.n) : 0, queued: itemsWaiting() };
}

function noteState(ok: boolean, n: number): void {
  saveJson(STATE_KEY, { at: Date.now(), ok: ok, n: n });
}

function itemsOf(payload: string): number {
  try {
    const parsed = JSON.parse(payload) as { items?: unknown };
    return Array.isArray(parsed.items) ? parsed.items.length : 0;
  } catch (e) {
    return 0;
  }
}

/** One attempt: the injected sender or the live one; a throw counts as a failure, never as an error up. */
function post(ctx: SourceContext, payload: string, send?: Send): Promise<boolean> {
  const fn = send || sender;
  try {
    return Promise.resolve(fn(ctx, { payload })).then(
      (res) => !!(res && (res.ok === true || res.status === 200)),
      () => false,
    );
  } catch (e) {
    return Promise.resolve(false);
  }
}

async function sendOrQueue(ctx: SourceContext, payload: string, send?: Send): Promise<boolean> {
  const took = await post(ctx, payload, send);
  const n = itemsOf(payload);
  if (took) {
    noteState(true, n);
    return true;
  }
  const list = queued();
  if (list.indexOf(payload) < 0) list.push(payload);
  saveQueue(list);
  noteState(false, n);
  return false;
}

/**
 * Sends what earlier cycles could not deliver (oldest first). Stops at the first failure, so a device without
 * network does not spend a timeout per batch. Returns how many batches billing took and how many are left.
 */
export async function flushReports(ctx: SourceContext, send?: Send): Promise<{ sent: number; left: number }> {
  const list = queued();
  if (!list.length) return { sent: 0, left: 0 };
  const left: string[] = [];
  let sent = 0;
  for (let i = 0; i < list.length; i++) {
    const payload = list[i];
    const took = await post(ctx, payload, send);
    if (took) {
      sent++;
      noteState(true, itemsOf(payload));
      continue;
    }
    left.push(payload);
    noteState(false, 0);
    // the rest waits for a cycle that can reach the server
    left.push(...list.slice(i + 1));
    break;
  }
  saveQueue(left);
  return { sent: sent, left: left.length };
}

/** Batches waiting for a cycle that reaches the server. */
export function queuedReports(): number {
  return queued().length;
}
