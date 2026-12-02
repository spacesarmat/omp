/**
 * Sends the queued subscription finds to Telegram.
 *
 * Same order as the subscription reminders: claim first (so a second tick, a restart or a standby
 * instance cannot send the same batch twice), then send, then confirm or release the claim. Only
 * sendMessage is used - this bot keeps polling getUpdates and never a webhook.
 *
 * `send` and `isActive` come from the caller: the bot token and the paid-state rules live in
 * server.mjs, this module stays free of them and is testable with two fakes.
 */
import { claimNotices, formatNotice, planNotifies, finishNotice, releaseStaleClaims } from './subsFindings.mjs';

/**
 * @param {{store: {read: Function, update: Function}, send: (chatId: string, text: string) => Promise<unknown>,
 *          isActive?: (accountId: string) => boolean, now?: number, log?: (kind: string, claim: object) => void}} deps
 * @returns {Promise<{sent: number, failed: number}>}
 */
export async function runSubsNotices(deps) {
  const store = deps.store;
  const send = deps.send;
  if (!store || typeof send !== 'function') return { sent: 0, failed: 0 };
  const at = deps.now || Date.now();
  const isActive = deps.isActive || (() => true);
  // a claim left by a crash comes back before anything new is claimed
  await store.update((state) => ({ state: releaseStaleClaims(state, at) }));
  const claimed = await store.update((state) => {
    const r = claimNotices(state, at, isActive);
    return { state: r.state, result: r.list };
  });
  const list = Array.isArray(claimed) ? claimed : [];
  let sent = 0;
  let failed = 0;
  for (const claim of list) {
    let ok = false;
    try {
      const res = await send(claim.chatId, claim.text);
      // sendCopied answers { ok: false, messageId: 0 } when Telegram refuses the message (rate limit,
      // blocked bot, deleted account): a truthy object is not a delivery
      ok = !!(res && (res.ok === true || res.status === 200));
    } catch (e) {
      ok = false;
    }
    await store.update((state) => ({ state: finishNotice(state, claim, ok, at) }));
    if (ok) sent += 1;
    else failed += 1;
    if (deps.log) deps.log(ok ? 'sent' : 'failed', claim);
  }
  return { sent, failed };
}

export { formatNotice, planNotifies };
