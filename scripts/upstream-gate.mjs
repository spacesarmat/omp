// Guards for the TorrServer and 2160 Player update workflows.
//   node scripts/upstream-gate.mjs allow <branch>
//   node scripts/upstream-gate.mjs checks   (JSON array of {name,state} on stdin)
import { readFileSync } from 'node:fs';

const BOT_BRANCH = /^chore\/(?:torrserver|player2160)-[A-Za-z0-9._-]+$/;

export function branchMayAutoMerge(branch) {
  return BOT_BRANCH.test(String(branch || ''));
}

const DONE = new Set(['SUCCESS', 'SKIPPED', 'NEUTRAL']);
const BAD = new Set(['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);

const RUN_BAD = new Set(['failure', 'cancelled', 'timed_out', 'startup_failure']);

/**
 * A pull request opened with GITHUB_TOKEN also gets pull_request runs of the same workflows, and those
 * sit in "action_required" until a human approves them. They never finish on their own, so counting them
 * as a run that must turn green parks the gate until its own deadline kills the release.
 */
const RUN_PARKED = new Set(['action_required']);
const DISPATCHED = 'workflow_dispatch';

/**
 * Each expected workflow name must have a completed success and no failed run.
 * A missing or still running workflow waits. Runs parked on approval are ignored, and the
 * success that lets the gate pass must come from the run this workflow dispatched itself, so a
 * same-named run that happens to be green for another reason cannot stand in for the real check.
 * @returns {'pass'|'fail'|'wait'}
 */
export function runsVerdict(runs, expected) {
  const names = (expected || []).map((n) => String(n).trim()).filter(Boolean);
  if (!names.length) return 'fail';
  const list = Array.isArray(runs) ? runs : [];
  for (const name of names) {
    const group = list.filter((r) => r && r.name === name);
    if (!group.length) return 'wait';
    if (group.some((r) => RUN_BAD.has(r.conclusion))) return 'fail';
    const active = group.filter((r) => !RUN_PARKED.has(r.conclusion));
    if (!active.length) return 'wait';
    if (active.some((r) => r.status !== 'completed' || r.conclusion !== 'success')) return 'wait';
    if (!active.some((r) => r.event === DISPATCHED)) return 'wait';
  }
  return 'pass';
}

/**
 * The run this workflow may trust for a given name: completed, successful and started by the updater
 * itself. The newest one wins, and an empty answer means "not there yet".
 * @returns {number|''}
 */
export function dispatchedRunId(runs, name) {
  const list = Array.isArray(runs) ? runs : [];
  const rows = list
    .filter((r) => r && r.name === name && r.event === DISPATCHED && r.status === 'completed' && r.conclusion === 'success')
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return rows.length ? rows[0].databaseId : '';
}

/** @returns {'pass'|'fail'|'wait'} */
export function checksVerdict(checks) {
  if (!Array.isArray(checks) || checks.length === 0) return 'wait';
  if (checks.some((c) => c && BAD.has(c.state))) return 'fail';
  if (checks.every((c) => c && DONE.has(c.state))) return 'pass';
  return 'wait';
}

const cmd = process.argv[2];
if (cmd === 'allow') {
  const branch = process.argv[3] || '';
  if (!branchMayAutoMerge(branch)) {
    console.error(`refusing auto-merge for ${branch || '(empty)'}`);
    process.exit(1);
  }
  process.exit(0);
}
if (cmd === 'checks') {
  const checks = JSON.parse(readFileSync(0, 'utf8') || '[]');
  process.stdout.write(checksVerdict(checks) + '\n');
}
if (cmd === 'runs') {
  const expected = String(process.env.EXPECTED || '').split(',').map((s) => s.trim()).filter(Boolean);
  const runs = JSON.parse(readFileSync(0, 'utf8') || '[]');
  process.stdout.write(runsVerdict(runs, expected) + '\n');
}
if (cmd === 'dispatched') {
  // Prints the run id this workflow should inspect, or nothing when it is not there yet.
  const runs = JSON.parse(readFileSync(0, 'utf8') || '[]');
  const id = dispatchedRunId(runs, process.argv[3] || '');
  if (id !== '') process.stdout.write(id + '\n');
}
