// Rows that live outside the billing state snapshot and belong to one account.
//
// The state diff writer cannot reach these tables, so account deletion has to drop them itself. Order is
// child-first: `refresh_tokens` hangs off `devices` with ON DELETE CASCADE (schema.mjs:298), so deleting the
// device rows retires the tokens with them, and no other table here references another.
const TABLES = [
  'device_sync_mutations',
  'device_sync_seen',
  'device_sync_counters',
  'device_sync',
  'playback_progress',
  'devices',
];

/**
 * Deletes every row of this account that is not part of the state snapshot.
 * `query` must be the transaction client of the surrounding store.update, so a failure rolls the whole
 * deletion back instead of leaving an account half erased.
 * Returns { table: rowCount }.
 */
export async function purgeAccountSql(query, accountId) {
  const id = String(accountId || '');
  if (!id) throw new Error('purgeAccountSql needs an accountId');
  const out = {};
  for (const table of TABLES) {
    const res = await query('DELETE FROM ' + table + ' WHERE account_id = $1', [id]);
    out[table] = res.rowCount;
  }
  return out;
}
