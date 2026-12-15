// Rows an account deletion has to reach through SQL, because the state diff writer cannot reach them.
//
// Two groups, and both are real copies of the user's data.
//
// The first is tables the state snapshot does not carry at all: the device registry, the device sync log and
// playback positions. Nothing in the state names them, so writeDiff never visits them.
//
// The second is rows of append-only log tables (support_messages, activation_attempts, audit, webhook_problems).
// A row the code trimmed from the state array is only marked `live = false` (store.mjs:156) and keeps every
// column, so an archived support message still holds its text and a trimmed audit row still holds the account
// id in `actor`/`detail`/`extra`. The state pass in accountPurge.mjs cannot see those rows: a read loads the
// live ones only.
//
// Order is child-first: `refresh_tokens` hangs off `devices` with ON DELETE CASCADE (schema.mjs:300), so
// deleting the device rows retires the tokens with them, and no other table here references another.
import { tokenPattern } from '../../accountPurge.mjs';

const TABLES = [
  'device_sync_changes',
  'device_sync_mutations',
  'device_sync_seen',
  'device_sync_counters',
  'device_sync',
  'playback_progress',
  'devices',
];

/**
 * Drops this account's rows the state cannot reach and pseudonymizes the archived log copies.
 * `query` must be a function (the caller wraps the transaction client of store.update), so a failure rolls the
 * whole deletion back instead of leaving an account half erased. Returns { table: rowCount }.
 */
export async function purgeAccountSql(query, { accountId, telegramId, pseudo }) {
  const id = String(accountId || '');
  const anon = String(pseudo || '');
  if (!id) throw new Error('purgeAccountSql needs an accountId');
  if (!anon) throw new Error('purgeAccountSql needs a pseudonym');
  const out = {};
  for (const table of TABLES) {
    const res = await query('DELETE FROM ' + table + ' WHERE account_id = $1', [id]);
    out[table] = res.rowCount;
  }
  // Support text is keyed by the Telegram id, not the account id, and lives in an append-only table.
  const tg = String(telegramId || '');
  const support = tg ? await query('DELETE FROM support_messages WHERE telegram_id = $1', [tg]) : { rowCount: 0 };
  out.support_messages = support.rowCount;
  // Attempts keep their counters and timestamps for abuse checks; the device and the account behind them do not.
  const attempts = await query("UPDATE activation_attempts SET account_id = $2, device_id = '' WHERE account_id = $1", [id, anon]);
  out.activation_attempts = attempts.rowCount;
  // Audit rows written before account_id existed name the account only in actor, detail or the extra document,
  // and unlinkDeviceTelegram names it through the Telegram id. Both ids go, the accounting fields stay.
  // Matching is word-bounded (tokenPattern): Telegram id 424242 must not rewrite a row about 14242420, and an
  // admin who acted on this person's behalf stays in actor. Every Telegram clause is guarded too, because
  // LIKE '%' || '' || '%' would match the whole table.
  const patId = tokenPattern(id);
  const patTg = tokenPattern(tg);
  const audit = await query(
    "UPDATE audit SET account_id = CASE WHEN account_id = $1 OR ((account_id IS NULL OR account_id = '') AND (actor->>'id' = $1 OR detail ~ $5 OR extra::text ~ $5)) THEN $2 ELSE account_id END, actor = CASE WHEN actor->>'id' = $1 OR ($3 <> '' AND actor->>'id' = $3) THEN $4::jsonb ELSE actor END, detail = regexp_replace(regexp_replace(detail, $5, $2, 'g'), $6, $2, 'g'), extra = regexp_replace(regexp_replace(extra::text, $5, $2, 'g'), $6, $2, 'g')::jsonb WHERE account_id = $1 OR actor->>'id' = $1 OR detail ~ $5 OR extra::text ~ $5 OR ($3 <> '' AND (actor->>'id' = $3 OR detail ~ $6 OR extra::text ~ $6))",
    [id, anon, tg, JSON.stringify({ kind: 'anon', id: anon }), patId, patTg],
  );
  out.audit = audit.rowCount;
  // A webhook problem line quotes the payment label, and a label can be «new:<account id>». The account id
  // itself is not a parameter here: Postgres cannot type a parameter a statement never mentions.
  const hooks = await query(
    "UPDATE webhook_problems SET label = regexp_replace(regexp_replace(label, $3, $1, 'g'), $4, $1, 'g'), extra = regexp_replace(regexp_replace(extra::text, $3, $1, 'g'), $4, $1, 'g')::jsonb WHERE label ~ $3 OR extra::text ~ $3 OR ($2 <> '' AND (label ~ $4 OR extra::text ~ $4))",
    [anon, tg, patId, patTg],
  );
  out.webhook_problems = hooks.rowCount;
  return out;
}
