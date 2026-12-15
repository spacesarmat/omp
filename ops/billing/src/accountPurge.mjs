// Account deletion (RuStore п. 5.4): what leaves the database and what stays but stops identifying a person.
//
// Two groups, and the difference matters. Records whose only purpose was the account (the account itself, its
// subscriptions, activation codes and their device bindings, device links, support threads, referral graph) are
// deleted outright. Records the developer must keep for accounting and tax reconciliation (payments, purchases,
// donations, audit trail, activation attempts, promo usage) stay in the database, but every column that names a
// person is replaced by an irreversible pseudonym, so the retained row is no longer personal data.
//
// Crash reports are not touched here: a group is keyed by a hashed device id and reaches an account only through
// the devices registry, so deleting the device rows unlinks them on its own.
import { createHmac } from 'node:crypto';

/** Deterministic per account, irreversible without the secret, short enough for a text column. */
export function pseudonym(secret, id) {
  const key = String(secret || '');
  if (!key) throw new Error('pseudonym needs the token secret');
  return 'anon-' + createHmac('sha256', key).update(String(id || '')).digest('hex').slice(0, 32);
}

const eq = (v, wanted) => wanted && String(v || '') === String(wanted);

/** Replaces an id inside a free-text field; audit details and diffs quote the account and the Telegram id. */
function redactText(text, needles) {
  let s = String(text || '');
  for (const [needle, pseudo] of needles) if (needle && s.includes(needle)) s = s.split(needle).join(pseudo);
  return s;
}

/** An audit diff line can name the account in a value («accountId: acc-1111»), never in the field name. */
function redactDiff(line, needles) {
  if (!line || typeof line !== 'object') return line;
  const next = { ...line };
  for (const f of ['was', 'now', 'source']) if (typeof next[f] === 'string') next[f] = redactText(next[f], needles);
  return next;
}

/** True when a row names the account anywhere it is allowed to store text. */
function namesAccount(row, needles) {
  if (!row || typeof row !== 'object') return false;
  const id = needles.length ? needles[0][0] : '';
  if (eq(row.accountId, id) || eq(row.actor && row.actor.id, id) || eq(row.actor && row.actor.id, needles.length > 1 ? needles[1][0] : '')) return true;
  for (const f of ['detail', 'label']) if (typeof row[f] === 'string' && needles.some(([n]) => n && row[f].includes(n))) return true;
  return (
    Array.isArray(row.diff) &&
    row.diff.some((line) => line && typeof line === 'object' && ['was', 'now', 'source'].some((f) => typeof line[f] === 'string' && needles.some(([n]) => n && line[f].includes(n))))
  );
}

/**
 * Returns a new state without the account. `identifiers` = { accountId, telegramId }.
 * The caller runs this inside store.update, so the diff writer deletes the removed rows and rewrites the
 * anonymized ones; nothing here touches SQL.
 */
export function purgeAccount(state, { accountId, telegramId, secret }) {
  const pseudo = pseudonym(secret, accountId);
  const tId = String(telegramId || '');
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
  const needles = [[String(accountId || ''), pseudo]];
  if (tId) needles.push([tId, pseudo]);
  const anon = (rows, { clear = [], texts = [], match } = {}) =>
    (rows || []).map((row) => {
      if (!(match ? match(row) : eq(row.accountId, accountId))) return row;
      const next = { ...row };
      // a row that only quotes this Telegram id can belong to somebody else: keep their account id and actor
      const mine = eq(row.accountId, accountId) || !row.accountId;
      if (mine) next.accountId = pseudo;
      for (const f of clear) if (mine && next[f] !== undefined) next[f] = f === 'actor' ? { kind: 'anon', id: pseudo } : '';
      for (const f of texts) if (typeof next[f] === 'string') next[f] = redactText(next[f], needles);
      if (Array.isArray(next.diff)) next.diff = next.diff.map((line) => redactDiff(line, needles));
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
      donations,
      promos,
      outbox,
    },
    pseudo,
    counts,
  };
}
