// A subscription the person wants announced in Telegram sends its new finds to billing; the bot then writes
// them (ops/billing/src/subsNotify.mjs). The check itself runs here, on the device, so this is the only place
// that knows what was new. Reporting never blocks or breaks a check: it is fire and forget, and a device that
// is offline simply misses that one batch (the next check reports its own new finds).
import { billingPost } from '../billing/client';
import { withDeviceToken } from '../billing/tokens';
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
 * throws, because a check must not fail because of a notice.
 */
export function reportFindings(ctx: SourceContext, sub: Subscription, findings: Finding[], send?: Send): Promise<boolean> {
  const payload = buildReport(sub, findings);
  if (!payload) return Promise.resolve(false);
  try {
    return Promise.resolve((send || sender)(ctx, { payload })).then(
      (res) => !!(res && (res.ok === true || res.status === 200)),
      () => false,
    );
  } catch (e) {
    return Promise.resolve(false);
  }
}
