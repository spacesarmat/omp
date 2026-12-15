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

/** Replaces an id inside a free-text field; audit details quote the account they act on. */
function redactText(text, accountId, pseudo) {
  const s = String(text || '');
  return accountId && s.includes(accountId) ? s.split(accountId).join(pseudo) : s;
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
  const anon = (rows, fields) =>
    (rows || []).map((row) => {
      if (!eq(row.accountId, accountId)) return row;
      const next = { ...row, accountId: pseudo };
      for (const f of fields) if (next[f] !== undefined) next[f] = f === 'actor' ? { kind: 'anon', id: pseudo } : '';
      if (typeof next.detail === 'string') next.detail = redactText(next.detail, accountId, pseudo);
      counts.anonymized++;
      return next;
    });

  const payments = anon(state.payments, []);
  // Invoice and payment links point back at the payer through the provider; the accounting needs the invoice id,
  // it does not need the URL anyone could open.
  const purchases = anon(state.purchases, ['payUrl', 'webUrl']);
  const attempts = anon(state.attempts, ['deviceId']);
  const audit = anon(state.audit, ['actor']);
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
