// Account deletion (RuStore п. 5.4): what leaves the database and what stays but stops identifying a person.
//
// Two groups, and the difference matters. Records whose only purpose was the account (the account itself, its
// subscriptions, activation codes and their device bindings, device links, support threads, referral graph) are
// deleted outright. Records the developer must keep for accounting and tax reconciliation (payments, purchases,
// donations, audit trail, activation attempts, promo usage) stay in the database, but every column that names a
// person is replaced by an irreversible pseudonym, so the retained row is no longer personal data.
//
// Crash reports are keyed by a hashed device id, not by the account, so they are unlinked through the device
// hashes the caller passes in (crashHashes): the reports go, the hashes leave the group's device list.
import { createHmac, randomInt } from 'node:crypto';
import { deviceKey } from './desk.mjs';

/** Deterministic per account, irreversible without the secret, short enough for a text column. */
export function pseudonym(secret, id) {
  const key = String(secret || '');
  if (!key) throw new Error('pseudonym needs the token secret');
  return 'anon-' + createHmac('sha256', key).update(String(id || '')).digest('hex').slice(0, 32);
}

const eq = (v, wanted) => wanted && String(v || '') === String(wanted);

/**
 * The devices whose crash reports belong to this account, split by whether the account still owns them.
 * Current: the bound activation codes, the pairing links, `linkedDevices` (the only list an account without a
 * subscription ever has) and the registry rows that are still bound. Past: the registry rows the account lost -
 * unbinding a code keeps the row - each with the moment the ownership ended, because the same phone can be
 * reactivated under another account, and its later reports are not ours to delete.
 */
export function accountCrashOwners(state, accountId, registryRows) {
  const ids = new Set();
  const subs = new Set((state.subscriptions || []).filter((s) => s && eq(s.accountId, accountId)).map((s) => s.id));
  for (const c of state.codes || []) if (subs.has(c.subscriptionId) && c.deviceId) ids.add(String(c.deviceId));
  for (const l of state.links || []) if (l && eq(l.accountId, accountId) && l.deviceId) ids.add(String(l.deviceId));
  const acc = (state.accounts || []).find((a) => a && eq(a.id, accountId));
  for (const d of acc && Array.isArray(acc.linkedDevices) ? acc.linkedDevices : []) if (d) ids.add(String(d));
  const past = [];
  for (const row of registryRows || []) {
    const id = String((row && (row.deviceId || row.device_id)) || '');
    if (!id) continue;
    const status = String((row && row.status) || '');
    const until = Number(row && (row.revokedAt !== undefined ? row.revokedAt : row.revoked_at)) || 0;
    if (!status || status === 'active' || !until) {
      ids.add(id);
      continue;
    }
    const from = Number(row && (row.boundAt !== undefined ? row.boundAt : row.bound_at)) || 0;
    past.push({ hash: deviceKey(id).slice(0, 16), from, until });
  }
  return { hashes: [...ids].map((d) => deviceKey(d).slice(0, 16)), past };
}

/** A code is short-lived and single-use: it is the only proof of control for an account without a device token. */
export const DELETE_CODE_TTL_MS = 10 * 60 * 1000;
export const DELETE_CODE_TRIES = 5;

function codeHash(secret, accountId, code) {
  const key = String(secret || '');
  if (!key) throw new Error('delete code needs the token secret');
  return createHmac('sha256', key).update(String(accountId || '') + '|' + String(code || '')).digest('hex');
}

/**
 * Stores a fresh 6-digit confirmation code for this account. The caller sends it to the linked Telegram chat and
 * never returns it over HTTP. An account that asks twice simply gets a new code: the old one stops working.
 */
export function issueDeleteCode(state, { accountId, deviceId, secret, now }) {
  const code = String(randomInt(0, 1000000)).padStart(6, '0');
  const row = { hash: codeHash(secret, accountId, code), at: Number(now) || Date.now(), deviceId: String(deviceId || ''), tries: 0 };
  return { state: { ...state, deleteCodes: { ...(state.deleteCodes || {}), [String(accountId)]: row } }, code };
}

/** Checks a code. A match consumes it, a wrong guess costs a try, an old row is dropped on sight. */
export function verifyDeleteCode(state, { accountId, code, secret, now }) {
  const key = String(accountId || '');
  const cur = state.deleteCodes ? state.deleteCodes[key] : null;
  const drop = () => {
    const next = { ...(state.deleteCodes || {}) };
    delete next[key];
    return { ...state, deleteCodes: next };
  };
  if (!cur) return { state, ok: false, error: 'no_code' };
  const at = Number(cur.at) || 0;
  if (!at || (Number(now) || Date.now()) - at > DELETE_CODE_TTL_MS) return { state: drop(), ok: false, error: 'expired' };
  if (Number(cur.tries) >= DELETE_CODE_TRIES) return { state: drop(), ok: false, error: 'too_many' };
  if (String(cur.hash) !== codeHash(secret, key, code)) {
    const tries = Number(cur.tries) + 1;
    return { state: { ...state, deleteCodes: { ...(state.deleteCodes || {}), [key]: { ...cur, tries } } }, ok: false, error: 'bad_code' };
  }
  return { state: drop(), ok: true };
}

const RE_META = /[.*+?^${}()|[\]\\]/g;

/**
 * A whole-token matcher for one identifier. Substring matching is not acceptable: deleting Telegram id 424242
 * must not rewrite a row about 14242420. Digits get digit lookarounds, the rest gets word boundaries.
 */
function tokenRe(value) {
  const n = String(value || '');
  if (!n) return null;
  const body = n.replace(RE_META, '\\$&');
  return /^\d+$/.test(n) ? new RegExp('(?<!\\d)' + body + '(?!\\d)', 'g') : new RegExp('\\b' + body + '\\b', 'g');
}

/** The same rule for Postgres ARE: \m and \M are word start and word end. */
export function tokenPattern(value) {
  const n = String(value || '');
  return n ? '\\m' + n.replace(/\\/g, '\\\\') + '\\M' : '(?!)';
}

function testToken(re, text) {
  if (!re) return false;
  re.lastIndex = 0;
  const hit = re.test(String(text || ''));
  re.lastIndex = 0;
  return hit;
}

/** Replaces an id inside a free-text field; audit details and diffs quote the account and the Telegram id. */
function redactText(text, needles, pseudo) {
  let s = String(text || '');
  for (const n of needles) if (n.re) s = s.replace(n.re, pseudo);
  return s;
}

/** An audit diff line can name the account in a value («accountId: acc-1111»), never in the field name. */
function redactDiff(line, needles, pseudo) {
  if (!line || typeof line !== 'object') return line;
  const next = { ...line };
  for (const f of ['was', 'now', 'source']) if (typeof next[f] === 'string') next[f] = redactText(next[f], needles, pseudo);
  return next;
}

/** True when a row names the account anywhere it is allowed to store text. */
function namesAccount(row, needles) {
  if (!row || typeof row !== 'object') return false;
  if (needles.some((n) => eq(row.accountId, n.value) || eq(row.actor && row.actor.id, n.value))) return true;
  for (const f of ['detail', 'label']) {
    if (typeof row[f] === 'string' && needles.some((n) => testToken(n.re, row[f]))) return true;
  }
  return (
    Array.isArray(row.diff) &&
    row.diff.some((line) => line && typeof line === 'object' && ['was', 'now', 'source'].some((f) => typeof line[f] === 'string' && needles.some((n) => testToken(n.re, line[f]))))
  );
}

/**
 * Returns a new state without the account. `identifiers` = { accountId, telegramId, crashHashes }.
 * The caller runs this inside store.update, so the diff writer deletes the removed rows and rewrites the
 * anonymized ones; the archived copies of the log tables are handled by purgeSql.mjs.
 */
export function purgeAccount(state, { accountId, telegramId, secret, crashHashes, crashPast }) {
  const pseudo = pseudonym(secret, accountId);
  const tId = String(telegramId || '');
  const needles = [accountId, tId].filter(Boolean).map((value) => ({ value: String(value), re: tokenRe(value) }));
  const hashes = new Set((crashHashes || []).map((h) => String(h || '')).filter(Boolean));
  const counts = {
    accounts: 0,
    subscriptions: 0,
    codes: 0,
    sessions: 0,
    links: 0,
    supportMessages: 0,
    supportReplies: 0,
    referrals: 0,
    anonymized: 0,
    findings: 0,
    deskEvents: 0,
    crashReports: 0,
  };

  const accounts = (state.accounts || []).filter((a) => {
    const drop = eq(a.id, accountId) || (tId && eq(a.telegramId, tId));
    if (drop) counts.accounts++;
    return !drop;
  });

  const deadSubs = new Set((state.subscriptions || []).filter((s) => eq(s.accountId, accountId)).map((s) => s.id));
  const subscriptions = (state.subscriptions || []).filter((s) => {
    const drop = deadSubs.has(s.id);
    if (drop) counts.subscriptions++;
    return !drop;
  });

  const deadCodes = new Set((state.codes || []).filter((c) => deadSubs.has(c.subscriptionId)).map((c) => c.id));
  const codes = (state.codes || []).filter((c) => {
    const drop = deadCodes.has(c.id);
    if (drop) counts.codes++;
    return !drop;
  });

  const sessions = (state.sessions || []).filter((s) => {
    const drop = deadCodes.has(s.codeId);
    if (drop) counts.sessions++;
    return !drop;
  });

  const links = (state.links || []).filter((l) => {
    const drop = eq(l.accountId, accountId);
    if (drop) counts.links++;
    return !drop;
  });

  const supportMessages = (state.supportMessages || []).filter((m) => {
    const drop = tId && eq(m.telegramId, tId);
    if (drop) counts.supportMessages++;
    return !drop;
  });
  const supportReplies = (state.supportReplies || []).filter((r) => {
    const drop = tId && eq(r.telegramId, tId);
    if (drop) counts.supportReplies++;
    return !drop;
  });
  let supportClosed = state.supportClosed;
  if (supportClosed && Object.prototype.hasOwnProperty.call(supportClosed, tId)) {
    supportClosed = { ...supportClosed };
    delete supportClosed[tId];
  }

  const inReferral = (r) => eq(r.friendId, accountId) || eq(r.referrerId, accountId);
  const referralBinds = (state.referralBinds || []).filter((r) => !inReferral(r));
  const referralJournal = (state.referralJournal || []).filter((r) => !inReferral(r));
  counts.referrals =
    (state.referralBinds || []).length - referralBinds.length + ((state.referralJournal || []).length - referralJournal.length);

  // Kept rows below: same accounting facts, no identifier of a person.
  const anon = (rows, { clear = [], texts = [], match } = {}) =>
    (rows || []).map((row) => {
      if (!(match ? match(row) : eq(row.accountId, accountId))) return row;
      const next = { ...row };
      // a row that only quotes this Telegram id can belong to somebody else: keep their account id
      const mine = eq(row.accountId, accountId) || !row.accountId;
      if (mine) next.accountId = pseudo;
      for (const f of texts) if (typeof next[f] === 'string') next[f] = redactText(next[f], needles, pseudo);
      if (Array.isArray(next.diff)) next.diff = next.diff.map((line) => redactDiff(line, needles, pseudo));
      for (const f of clear) {
        if (next[f] === undefined) continue;
        // an actor is replaced only when it IS this person: an admin who acted on their behalf stays
        if (f === 'actor') {
          if (needles.some((n) => eq(row.actor && row.actor.id, n.value))) next.actor = { kind: 'anon', id: pseudo };
          continue;
        }
        next[f] = '';
      }
      counts.anonymized++;
      return next;
    });

  // A payment label is «new:<account id>» or «buy:<purchase id>», so it quotes the account just like a column.
  const payments = anon(state.payments, { texts: ['label'] });
  // Invoice and payment links point back at the payer through the provider; the accounting needs the invoice id,
  // it does not need the URL anyone could open. A crypto quote keeps one link per network in cryptoLinks, so the
  // nested copies have to go with the top-level ones.
  const purchases = (state.purchases || []).map((row) => {
    if (!eq(row.accountId, accountId)) return row;
    const next = { ...row, accountId: pseudo, payUrl: '', webUrl: '' };
    if (next.cryptoLinks && typeof next.cryptoLinks === 'object') {
      const bag = {};
      for (const net of Object.keys(next.cryptoLinks)) {
        const link = next.cryptoLinks[net];
        bag[net] = link && typeof link === 'object' ? { ...link, payUrl: '', webUrl: '' } : link;
      }
      next.cryptoLinks = bag;
    }
    counts.anonymized++;
    return next;
  });
  const attempts = anon(state.attempts, { clear: ['deviceId'] });
  // unlinkDeviceTelegram logs the account in actor and detail without an accountId column, so matching on the
  // column alone would leave those rows naming the person.
  const audit = anon(state.audit, { clear: ['actor'], texts: ['detail', 'label'], match: (row) => namesAccount(row, needles) });
  // Webhook problem lines are part of the cached state as well, not only of the table: leaving them here would
  // keep the old label in the process cache, and the next write of that row would put the id back into the
  // database. purgeSql only reaches the rows the state does not carry.
  const webhooks = anon(state.webhooks, { texts: ['label'], match: (row) => namesAccount(row, needles) });
  const donations = (state.donations || []).map((d) => {
    if (!eq(d.accountId, accountId) && !(tId && eq(d.telegramId, tId))) return d;
    counts.anonymized++;
    return {
      ...d,
      accountId: pseudo,
      telegramId: pseudo,
      displayName: '',
      showName: false,
      nameHidden: true,
      payUrl: '',
      webUrl: '',
      comment: '',
      commentHidden: true,
    };
  });
  const promos = (state.promos || []).map((p) => {
    if (!(p.uses || []).some((u) => eq(u.accountId, accountId))) return p;
    return { ...p, uses: p.uses.map((u) => (eq(u.accountId, accountId) ? { ...u, accountId: pseudo } : u)) };
  });
  const outbox = (state.outbox || []).filter((o) => !eq(o.accountId, accountId) && !(tId && eq(o.telegramId, tId)));

  // These keys are not in the collections spec, so the store keeps them as documents in legacy_state. Nothing
  // in purgeSql.mjs can reach them: they have to be cleaned here or the account survives in them.
  let subsFindings = state.subsFindings;
  if (subsFindings && Object.prototype.hasOwnProperty.call(subsFindings, String(accountId))) {
    subsFindings = { ...subsFindings };
    delete subsFindings[String(accountId)];
    counts.findings = 1;
  }
  let deleteCodes = state.deleteCodes;
  if (deleteCodes && Object.prototype.hasOwnProperty.call(deleteCodes, String(accountId))) {
    deleteCodes = { ...deleteCodes };
    delete deleteCodes[String(accountId)];
  }
  const deskEvents = (state.deskEvents || []).filter((e) => !eq(e && e.accountId, accountId));
  let deskVersions = state.deskVersions;
  if (deskVersions && typeof deskVersions === 'object') {
    const kept = {};
    for (const key of Object.keys(deskVersions)) {
      const row = deskVersions[key];
      if (row && eq(row.accountId, accountId)) continue;
      kept[key] = row;
    }
    deskVersions = kept;
  }
  counts.deskEvents = (state.deskEvents || []).length - deskEvents.length;
  // Crash reports are keyed by a 16-char hash of the device id. `crashHashes` are the devices this account
  // still owns; `crashPast` are the devices it lost (an unbound code keeps its registry row) together with the
  // moment the ownership ended. A phone that was reactivated under another account keeps reporting under the
  // same hash, so its later reports must survive: only the ones from this account's periods go. One phone can
  // be bound, unbound, bound and unbound again, so a hash keeps every period it was owned in, not one cutoff.
  const pastByHash = new Map();
  for (const p of crashPast || []) {
    if (!p || !p.hash || hashes.has(String(p.hash))) continue;
    const until = Number(p.until) || 0;
    if (until <= 0) continue;
    const from = Number(p.from) || 0;
    const list = pastByHash.get(String(p.hash));
    if (list) list.push({ from, until });
    else pastByHash.set(String(p.hash), [{ from, until }]);
  }
  const ownedBy = (row) => {
    const h = String((row && row.device) || '');
    if (hashes.has(h)) return true;
    const periods = pastByHash.get(h);
    if (!periods) return false;
    const at = Number(row.at) || 0;
    return periods.some((p) => at >= p.from && at <= p.until);
  };
  const anyCrash = hashes.size > 0 || pastByHash.size > 0;
  const removedReports = anyCrash ? (state.crashReports || []).filter(ownedBy) : [];
  const crashReports = anyCrash ? (state.crashReports || []).filter((r) => !ownedBy(r)) : state.crashReports;
  // The newest report left in the group is what the admin may still read as its sample.
  const survivors = new Map();
  for (const r of crashReports || []) {
    if (!r || !r.groupId) continue;
    const prev = survivors.get(r.groupId);
    if (!prev || (Number(prev.at) || 0) <= (Number(r.at) || 0)) survivors.set(r.groupId, r);
  }
  const touched = new Set(removedReports.map((r) => r && r.groupId).filter(Boolean));
  let crashGroups = state.crashGroups;
  if (anyCrash && Array.isArray(crashGroups)) {
    crashGroups = crashGroups.map((g) => {
      if (!g) return g;
      const hit =
        touched.has(g.id) ||
        (g.devices || []).some((d) => hashes.has(String(d))) ||
        (g.occurrences || []).some(ownedBy);
      if (!hit) return g;
      const next = {
        ...g,
        // a device the account no longer owns stays in the list: it belongs to the next owner now
        devices: (g.devices || []).filter((d) => !hashes.has(String(d))),
        occurrences: (g.occurrences || []).filter((o) => !ownedBy(o)),
      };
      // title, stack and comment of a group are copied from the newest report that came in. A full report
      // leaves the 40-row ring long before the group forgets the device, so the sample is re-taken from a
      // survivor or cleared for every group this account's device appears in, not only for the groups whose
      // report is still in hand.
      const src = survivors.get(g.id);
      next.comment = src ? String(src.comment || '') : '';
      next.stack = src ? String(src.stack || '').slice(0, 4000) : '';
      next.title = src ? String(src.message || '').slice(0, 140) || 'сбой' : 'сбой';
      return next;
    });
  }
  counts.crashReports = removedReports.length;

  return {
    state: {
      ...state,
      accounts,
      subscriptions,
      codes,
      sessions,
      links,
      supportMessages,
      supportReplies,
      supportClosed,
      referralBinds,
      referralJournal,
      payments,
      purchases,
      attempts,
      audit,
      webhooks,
      donations,
      promos,
      outbox,
      subsFindings,
      deleteCodes,
      deskEvents,
      deskVersions,
      crashReports,
      crashGroups,
    },
    pseudo,
    counts,
  };
}
