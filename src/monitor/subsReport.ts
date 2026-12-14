// A subscription the person wants announced in Telegram sends its new finds to billing; the bot then writes
// them (ops/billing/src/subsNotify.mjs). The check itself runs here, on the device, so this is the only place
// that knows what was new. Reporting never blocks or breaks a check: it is fire and forget. A device that is
// offline keeps the batch in a queue (queue below) and sends it on a later cycle, because the finds of that
// batch are already marked seen on the phone and no next check would offer them again.
import { signal } from '@preact/signals';
import { billingPost } from '../billing/client';
import { withDeviceToken } from '../billing/tokens';
import { loadJson, saveJson } from '../store/storage';
import { getSubscription } from './subs';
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

function saveQueue(list: string[]): boolean {
  const ok = saveJson(QUEUE_KEY, list.slice(-QUEUE_MAX));
  reportTick.value++;
  return ok;
}

/**
 * Bumped whenever the queue or the delivery state changes. The account screen reads it so the line updates when
 * a send finishes while the screen is open - writing localStorage alone wakes nobody up.
 */
export const reportTick = signal(0);

function subIdOf(payload: string): string {
  try {
    return String((JSON.parse(payload) as { subscriptionId?: unknown }).subscriptionId || '');
  } catch (e) {
    return '';
  }
}

/** True when this subscription still wants notices (deleted or switched off: its queued batches are dropped). */
function stillWants(payload: string): boolean {
  const id = subIdOf(payload);
  if (!id) return false;
  const sub = getSubscription(id);
  return !!sub && sub.notifyTelegram === true;
}

/**
 * Drops the queued batches of one subscription: the person switched its notices off or deleted it, and a batch
 * that survives would be announced later as if nothing happened (billing reads its time as newer than the
 * switch-off mark). Local only - it does not wait for the server.
 */
export function dropQueuedFor(subId: string): number {
  if (!subId) return 0;
  const list = queued();
  const kept = list.filter((p) => subIdOf(p) !== subId);
  if (kept.length === list.length) return 0;
  saveQueue(kept);
  return list.length - kept.length;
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
  reportTick.value++;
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
  const n = itemsOf(payload);
  // durable first: a background check does not wait for this request, and the page can be destroyed while it is
  // still in flight (Android drops the bridge replies after finish). If the answer never arrives, the batch is
  // already stored and a later cycle sends it
  const held = enqueue(payload);
  const took = await post(ctx, payload, send);
  if (took) drop(payload);
  noteState(took, took ? n : 0);
  return took;
}

/**
 * Puts the report in the queue synchronously and starts the send. Nothing here changes which results count as
 * seen: a release the phone found stays found, and a notice that cannot be stored is reported by the log (a
 * refused write is named there) rather than by showing the same release as new on every check.
 */
export function holdReport(ctx: SourceContext, sub: Subscription, findings: Finding[], send?: Send): void {
  const payload = buildReport(sub, findings);
  if (!payload) return;
  enqueue(payload);
  void post(ctx, payload, send).then((took) => {
    if (took) drop(payload);
    noteState(took, took ? itemsOf(payload) : 0);
  });
}

/**
 * Adds a batch to the queue unless the same one is already waiting; keeps the newest QUEUE_MAX. A phone with a
 * full storage gets one more try after dropping the oldest waiting batches: losing an old notice beats losing
 * the release the person just found.
 */
function enqueue(payload: string): boolean {
  const list = queued();
  if (list.indexOf(payload) >= 0) return true;
  list.push(payload);
  if (saveQueue(list)) return true;
  list.splice(0, Math.max(1, Math.ceil(list.length / 4)));
  return saveQueue(list);
}

/** Removes one delivered batch, reading the queue as it is now (another cycle may have appended to it). */
function drop(payload: string): void {
  const list = queued();
  const i = list.indexOf(payload);
  if (i < 0) return;
  list.splice(i, 1);
  saveQueue(list);
}

let draining: Promise<{ sent: number; left: number }> | null = null;
/** After a failed flush the next attempt waits: a phone without network checks many subscriptions in a row. */
export const FLUSH_RETRY_MS = 10 * 60 * 1000;
let retryAfter = 0;

/** Forgets the backoff (tests, and a person who just turned the network on). */
export function clearFlushBackoff(): void {
  retryAfter = 0;
}

/**
 * Sends what earlier cycles could not deliver (oldest first). Stops at the first failure, so a device without
 * network does not spend a timeout per batch, and does not try again for FLUSH_RETRY_MS - otherwise every
 * subscription of a run repeats the same doomed request. Each success removes just that batch from the queue as
 * it is now, so a report appended by a check running alongside survives. One flush at a time: a second caller
 * joins the one in flight instead of racing it.
 */
export function flushReports(ctx: SourceContext, send?: Send): Promise<{ sent: number; left: number }> {
  if (draining) return draining;
  if (Date.now() < retryAfter) return Promise.resolve({ sent: 0, left: queued().length });
  draining = runFlush(ctx, send).then(
    (r) => {
      draining = null;
      if (r.left > 0) retryAfter = Date.now() + FLUSH_RETRY_MS;
      return r;
    },
    () => {
      draining = null;
      retryAfter = Date.now() + FLUSH_RETRY_MS;
      return { sent: 0, left: queued().length };
    },
  );
  return draining;
}

async function runFlush(ctx: SourceContext, send?: Send): Promise<{ sent: number; left: number }> {
  const batch = queued();
  let sent = 0;
  for (let i = 0; i < batch.length; i++) {
    const payload = batch[i];
    // dropped while this cycle runs (the notices were switched off and back on, or the subscription deleted
    // and re-added): the snapshot still holds it, the queue does not
    if (queued().indexOf(payload) < 0) continue;
    // notices were switched off or the subscription deleted while this waited for a network: it must not be
    // announced later as news of a subscription nobody asks about anymore
    if (!stillWants(payload)) {
      drop(payload);
      continue;
    }
    const took = await post(ctx, payload, send);
    if (!took) {
      noteState(false, 0);
      return { sent: sent, left: queued().length };
    }
    drop(payload);
    sent++;
    noteState(true, itemsOf(payload));
  }
  return { sent: sent, left: queued().length };
}

/** Releases waiting for a cycle that reaches the server (independent of the last attempt's result). */
export function queuedReports(): number {
  return itemsWaiting();
}
