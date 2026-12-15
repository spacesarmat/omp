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
  // Every Telegram clause is guarded: an unlinked account has no id, and LIKE '%' || '' || '%' would match the
  // whole table.
  const audit = await query(
    "UPDATE audit SET account_id = CASE WHEN account_id = $1 OR account_id IS NULL OR account_id = '' THEN $2 ELSE account_id END, actor = CASE WHEN account_id = $1 OR account_id IS NULL OR account_id = '' OR actor->>'id' = $1 OR ($3 <> '' AND actor->>'id' = $3) THEN $4::jsonb ELSE actor END, detail = replace(replace(detail, $1, $2), $3, $2), extra = replace(replace(extra::text, $1, $2), $3, $2)::jsonb WHERE account_id = $1 OR actor->>'id' = $1 OR ($3 <> '' AND (actor->>'id' = $3 OR detail LIKE '%' || $3 || '%' OR extra::text LIKE '%' || $3 || '%')) OR detail LIKE '%' || $1 || '%' OR extra::text LIKE '%' || $1 || '%'",
    [id, anon, tg, JSON.stringify({ kind: 'anon', id: anon })],
  );
  out.audit = audit.rowCount;
  // A webhook problem line quotes the payment label, and a label can be «new:<account id>».
  const hooks = await query(
    "UPDATE webhook_problems SET label = replace(replace(label, $1, $2), $3, $2), extra = replace(replace(extra::text, $1, $2), $3, $2)::jsonb WHERE label LIKE '%' || $1 || '%' OR extra::text LIKE '%' || $1 || '%' OR ($3 <> '' AND (label LIKE '%' || $3 || '%' OR extra::text LIKE '%' || $3 || '%'))",
    [id, anon, tg],
  );
  out.webhook_problems = hooks.rowCount;
  return out;
}
