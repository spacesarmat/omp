/**
 * Monitor findings reported by devices, and the queue of Telegram notices for them.
 *
 * A subscription check runs on the device (the phone searches through the person's own sources), so the server
 * learns about a new find only when a device reports it. This module owns that data: what was reported, what is
 * still waiting for a notice, and what may be sent now. It is pure - no HTTP, no bot call, no Postgres: the
 * endpoint stores the result through ctx.store.update, the bot loop asks it for a plan and sends with
 * sendMessage only.
 *
 * Permission is the subscription's own flag (`notifyTelegram`) plus a linked Telegram account plus an active
 * subscription: nothing is sent to a person who did not turn it on, and an expired subscription goes silent.
 */

/** Reports kept per account; the oldest fall out when it overflows. */
export const FINDINGS_CAP = 40;
/** One notice carries at most this many finds; the rest wait for the next tick. */
export const BATCH_MAX = 5;
/** A person is not written to more often than this. */
export const SEND_MIN_MS = 30 * 60 * 1000;
/** A find older than this is dropped unsent (a week of silence means the person moved on). */
export const STALE_MS = 7 * 24 * 60 * 60 * 1000;
/** An infohash is 40 hex characters; anything longer is a client bug or an attack. */
const HASH_MAX = 64;

function cleanText(v, max) {
  // control characters become spaces (a tracker title carries \r\n), and a run of spaces collapses:
  // «Раздача  1080p» and «а\r\nб» must reach the message as one clean gap
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, max);
}

function validHash(v) {
  const h = cleanText(v, HASH_MAX).toLowerCase();
  return /^[0-9a-f]{40}$/.test(h) ? h : '';
}

/**
 * Validates one device report: {deviceId, subscriptionId, notifyTelegram, items: [{infohash, title, ...}]}.
 * Returns {ok, rows, error} - a rejected report never reaches the state.
 */
export function parseReport(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad_body' };
  const subId = cleanText(body.subscriptionId, 64);
  if (!subId) return { ok: false, error: 'bad_subscription' };
  if (!Array.isArray(body.items)) return { ok: false, error: 'bad_items' };
  const notify = body.notifyTelegram === true;
  const off = body.notifyTelegram === false;
  const rows = [];
  for (const item of body.items.slice(0, FINDINGS_CAP)) {
    const hash = item ? validHash(item.infohash) : '';
    const title = item ? cleanText(item.title, 200) : '';
    if (!hash || !title) continue;
    rows.push({
      hash,
      title,
      subId,
      subQuery: cleanText(item.query || body.query, 120),
      quality: cleanText(item.quality, 40),
      size: Number.isFinite(item.size) && item.size > 0 ? Math.trunc(item.size) : 0,
      seeders: Number.isFinite(item.seeders) && item.seeders >= 0 ? Math.trunc(item.seeders) : -1,
      device: cleanText(body.deviceId, 128),
      at: Number.isFinite(item.at) && item.at > 0 ? Math.trunc(item.at) : 0,
    });
  }
  if (!rows.length) {
    // a report that says the switch is off is a cancellation and needs no items
    if (off) return { ok: true, rows: [], notify: false, subIds: [subId] };
    return { ok: false, error: 'no_items' };
  }
  return { ok: true, rows, notify: !off, subIds: [subId] };
}

function bucket(state, accountId) {
  const cur = state.subsFindings && state.subsFindings[accountId];
  if (cur && Array.isArray(cur.rows)) return cur;
  return { rows: [], lastSent: 0 };
}

function trimRows(rows) {
  return rows.length > FINDINGS_CAP ? rows.slice(rows.length - FINDINGS_CAP) : rows;
}

/**
 * Stores reported finds for an account. The same infohash of the same subscription is kept once (the device
 * re-runs a check and reports again; several devices of one person report the same find). Reports with
 * notifyTelegram=false only refresh the flag: a subscription the person turned off must not be announced.
 */
export function recordFindings(state, accountId, report, now) {
  if (!accountId) return state;
  const all = state.subsFindings || {};
  const b = bucket(state, accountId);
  // rows already announced (and not returned by a failed send) must not queue twice: the second device
  // usually reports the same find after the first batch has left the queue
  const announced0 = b.announced || {};
  const known = new Set(b.rows.map((r) => r.subId + '|' + r.hash));
  Object.keys(announced0).forEach((k) => {
    if (now - announced0[k] <= STALE_MS) known.add(k);
  });
  if (report.notify === false) {
    // a cancellation carries no rows: adding them first would push other subscriptions' findings out
    // of a full queue before the cancel filter could remove them
    const ids = new Set(report.subIds || []);
    b.rows = b.rows.filter((r) => !ids.has(r.subId));
    const announced = { ...(b.announced || {}) };
    Object.keys(announced).forEach((k) => {
      if (ids.has(k.split('|')[0])) delete announced[k];
    });
    b.announced = announced;
    // claims that only hold this subscription may not come back later
    b.claims = (b.claims || []).filter((c) => {
      const rows = c.rows || [];
      return rows.length > 0 && rows.some((r) => !ids.has(r.subId));
    });
    const off = Object.assign(Object.create(null), b.off || {});
    ids.forEach((id) => {
      off[id] = now;
    });
    b.off = off;
    return { ...state, subsFindings: { ...all, [accountId]: b } };
  }
  let added = 0;
  for (const row of report.rows) {
    const key = row.subId + '|' + row.hash;
    if (known.has(key)) continue;
    known.add(key);
    b.rows.push({ ...row, seen: now });
    added++;
  }
  b.rows = trimRows(b.rows);
  if (report.notify === true) {
    // the mark stays on purpose: it is what stops a letter that was in flight during the cancellation
    // from returning after the switch is turned back on. Rows reported later have seen > mark and are
    // announced again; only marks older than the finding horizon are dropped.
    const off = Object.assign(Object.create(null), b.off || {});
    Object.keys(off).forEach((id) => {
      if (now - off[id] > STALE_MS) delete off[id];
    });
    b.off = off;
  }
  if (!added && all[accountId]) return state;
  return { ...state, subsFindings: { ...all, [accountId]: b } };
}

/** The same account+hash again is a duplicate; returns how many rows of this report were new. */
export function countNew(state, accountId, report) {
  const b = bucket(state, accountId);
  const now = Date.now();
  const announced = b.announced || {};
  const known = new Set(b.rows.map((r) => r.subId + '|' + r.hash));
  Object.keys(announced).forEach((k) => {
    if (now - announced[k] <= STALE_MS) known.add(k);
  });
  return report.rows.filter((r) => !known.has(r.subId + '|' + r.hash)).length;
}

/**
 * True when a row predates the moment the person switched this subscription off. The mark survives the
 * switch coming back on: a letter that was still in flight during the cancellation must not rejoin the
 * queue it was cancelled out of, while rows reported afterwards are announced again. The own-property
 * check matters - a subscriptionId of "constructor" would otherwise meet Object.prototype and silence a
 * live subscription forever.
 */
function cancelledBefore(b, row) {
  const off = b.off;
  if (!off || !Object.prototype.hasOwnProperty.call(off, row.subId)) return false;
  const mark = off[row.subId];
  return typeof mark === 'number' && (row.seen || 0) <= mark;
}

/**
 * What may be sent now: one entry per account, at most BATCH_MAX finds, never earlier than SEND_MIN_MS after
 * the previous notice, and only for a person whose subscription is active and who linked Telegram. `isActive`
 * comes from the caller (bot.mjs knows the paid state), so this module stays free of billing internals.
 */
export function planNotifies(state, now, isActive) {
  const all = state.subsFindings || {};
  const accounts = state.accounts || [];
  const plan = [];
  for (const acc of accounts) {
    const chatId = acc && acc.telegramId ? String(acc.telegramId) : '';
    if (!chatId) continue;
    const b = all[acc.id];
    if (!b || !b.rows.length) continue;
    if (b.lastSent && now - b.lastSent < SEND_MIN_MS) continue;
    if (typeof isActive === 'function' && !isActive(acc.id)) continue;
    const fresh = b.rows.filter((r) => (!r.at || now - r.at <= STALE_MS) && !cancelledBefore(b, r));
    if (!fresh.length) continue;
    // one subscription per message: a letter that mixes two searches would name the wrong one.
    // Object.create(null): a reported subscriptionId of "constructor" must not meet an inherited method
    const bySub = Object.create(null);
    for (const r of fresh) {
      if (!Object.prototype.hasOwnProperty.call(bySub, r.subId)) bySub[r.subId] = [];
      if (bySub[r.subId].length < BATCH_MAX) bySub[r.subId].push(r);
    }
    Object.keys(bySub).forEach((subId) => {
      plan.push({ accountId: acc.id, chatId, lang: acc.lang || 'ru', subId, rows: bySub[subId] });
    });
  }
  return plan;
}

/** Marks a sent batch: those rows leave the queue, and the send interval starts over. */
export function markSent(state, accountId, rows, now) {
  const all = state.subsFindings || {};
  const b = bucket(state, accountId);
  const sent = new Set(rows.map((r) => r.subId + '|' + r.hash));
  b.rows = b.rows.filter((r) => !sent.has(r.subId + '|' + r.hash));
  b.lastSent = now;
  return { ...state, subsFindings: { ...all, [accountId]: b } };
}

/** Drops everything older than STALE_MS (a device that went offline must not be shouted at later). */
export function dropStale(state, now) {
  const all = state.subsFindings || {};
  let changed = false;
  const next = {};
  for (const id of Object.keys(all)) {
    const b = all[id];
    if (!b || !Array.isArray(b.rows)) continue;
    const rows = b.rows.filter((r) => !r.at || now - r.at <= STALE_MS);
    if (rows.length === b.rows.length) next[id] = b;
    else {
      next[id] = { ...b, rows };
      changed = true;
    }
  }
  return changed ? { ...state, subsFindings: next } : state;
}

/** How many times one batch may be retried after Telegram refused it. */
export const SEND_TRIES = 3;

/**
 * Claims what must be sent now: the rows leave the queue into `claims`, and `lastSent` starts the pause,
 * so a second tick or a restart cannot send the same finds twice. The caller sends and then confirms or
 * releases each claim - the same order the subscription reminders use.
 */
export function claimNotices(state, now, isActive) {
  const plan = planNotifies(state, now, isActive);
  if (!plan.length) return { state, list: [] };
  const all = { ...(state.subsFindings || {}) };
  const list = [];
  for (const item of plan) {
    const b = all[item.accountId] || { rows: [], lastSent: 0 };
    const sent = new Set(item.rows.map((r) => r.subId + '|' + r.hash));
    b.rows = b.rows.filter((r) => !sent.has(r.subId + '|' + r.hash));
    const batch = item.rows
      .map((r) => r.subId + '|' + r.hash)
      .sort()
      .join(',');
    // a batch that already failed keeps its count: retries must really stop at SEND_TRIES
    const claim = {
      accountId: item.accountId,
      chatId: item.chatId,
      lang: item.lang,
      rows: item.rows,
      text: formatNotice(item.rows, item.lang),
      at: now,
      batch,
      tries: (b.retries && b.retries[batch]) || 0,
    };
    b.claims = (b.claims || []).concat([claim]);
    b.lastSent = now;
    // remember what left the queue: a second device may report the same find after the claim,
    // and re-announcing it would be a duplicate letter
    const announced = { ...(b.announced || {}) };
    for (const k of sent) announced[k] = now;
    const keys = Object.keys(announced);
    if (keys.length > FINDINGS_CAP * 4) {
      keys
        .sort((a, c) => announced[a] - announced[c])
        .slice(0, keys.length - FINDINGS_CAP * 4)
        .forEach((k) => delete announced[k]);
    }
    b.announced = announced;
    all[item.accountId] = b;
    list.push(claim);
  }
  return { state: { ...state, subsFindings: all }, list };
}

/**
 * A delivered claim disappears with its rows. A refused one comes back to the queue with its attempt count
 * (unless it went stale or the retries ran out) and the pause is lifted, so the next tick may try again.
 */
export function finishNotice(state, claim, ok, now) {
  const all = state.subsFindings || {};
  const b = all[claim.accountId];
  if (!b) return state;
  // one account can have several claims from the same tick (one per subscription): only the finished
  // batch may leave the list, the others must survive for releaseStaleClaims
  const batch = claim.batch || '';
  const next = {
    ...b,
    claims: (b.claims || []).filter((c) => c !== claim && (batch ? c.batch !== batch : !(c.at === claim.at && c.chatId === claim.chatId))),
  };
  const retries = { ...(b.retries || {}) };
  delete retries[batch];
  if (!ok) {
    const tries = (claim.tries || 0) + 1;
    const fresh = (claim.rows || []).filter((r) => (!r.at || now - r.at <= STALE_MS) && !cancelledBefore(b, r));
    if (tries < SEND_TRIES && fresh.length) {
      const known = new Set(next.rows.map((r) => r.subId + '|' + r.hash));
      next.rows = trimRows(fresh.filter((r) => !known.has(r.subId + '|' + r.hash)).concat(next.rows));
      retries[batch] = tries;
      next.lastSent = 0;
      // the rows are back in the queue: they are no longer "announced"
      const announced = { ...(b.announced || {}) };
      fresh.forEach((r) => delete announced[r.subId + '|' + r.hash]);
      next.announced = announced;
    }
  }
  next.retries = retries;
  return { ...state, subsFindings: { ...all, [claim.accountId]: next } };
}

/** A batch left claimed by a crash (the process died between claim and send) returns to the queue. */
export function releaseStaleClaims(state, now) {
  const all = state.subsFindings || {};
  let changed = false;
  const next = {};
  for (const id of Object.keys(all)) {
    const b = all[id];
    if (!b || !Array.isArray(b.claims) || !b.claims.length) {
      next[id] = b;
      continue;
    }
    const stuck = b.claims.filter((c) => now - c.at > SEND_MIN_MS);
    if (!stuck.length) {
      next[id] = b;
      continue;
    }
    const rows = stuck.reduce((acc, c) => acc.concat(c.rows || []), b.rows);
    const live = rows.filter((r) => !cancelledBefore(b, r));
    next[id] = { ...b, claims: b.claims.filter((c) => now - c.at <= SEND_MIN_MS), rows: trimRows(live), lastSent: 0 };
    changed = true;
  }
  return changed ? { ...state, subsFindings: next } : state;
}

const TEXT = {
  ru: { head: 'Новое по подписке', from: 'подписка', more: 'и ещё' },
  en: { head: 'New for your subscription', from: 'subscription', more: 'and' },
};

/** Message text: one line per find. Only ru and en for now - any other language falls back to English. */
export function formatNotice(rows, lang) {
  const t = TEXT[lang] || TEXT.en;
  const lines = rows.map((r) => {
    const bits = [r.quality, r.size ? Math.round(r.size / 1073741824 * 10) / 10 + ' GB' : ''].filter(Boolean);
    return '- ' + r.title + (bits.length ? ' (' + bits.join(', ') + ')' : '');
  });
  const head = t.head + (rows[0] && rows[0].subQuery ? ': ' + rows[0].subQuery : '');
  const extra = rows.length < FINDINGS_CAP - BATCH_MAX ? '' : ' (' + t.more + ' ' + (FINDINGS_CAP - BATCH_MAX) + ')';
  return head + '\n' + lines.join('\n') + extra;
}
