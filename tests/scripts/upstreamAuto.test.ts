import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { nextBeta, promoteUnreleased, webosVersion } from '../../scripts/omp-version.mjs';
import { branchMayAutoMerge, checksVerdict, dispatchedRunIds, runsVerdict } from '../../scripts/upstream-gate.mjs';

describe('next OMP beta', () => {
  it('steps a beta and starts a patch beta from a stable version', () => {
    expect(nextBeta('0.30.1-beta.5')).toBe('0.30.1-beta.6');
    expect(nextBeta('0.30.1-beta.6')).toBe('0.30.1-beta.7');
    expect(nextBeta('0.30.1-beta.9')).toBe('0.30.1-beta.10');
    expect(nextBeta('0.30.1')).toBe('0.30.2-beta.1');
    expect(webosVersion('0.30.1-beta.6')).toBe('0.30.1');
    expect(webosVersion('0.30.2-beta.1')).toBe('0.30.2');
    expect(() => nextBeta('0.30.1-rc.1')).toThrow(/Bad version/);
  });

  it('renames the unreleased heading and keeps the bullets', () => {
    const ru = '# Changes\n\n## Не выпущено\n\n- Встроенный TorrServer обновлён до MatriX.9\n\n## 0.30.1-beta.5\n\n- old\n';
    expect(promoteUnreleased(ru, '0.30.1-beta.6', false)).toBe(
      '# Changes\n\n## 0.30.1-beta.6\n\n- Встроенный TorrServer обновлён до MatriX.9\n\n## 0.30.1-beta.5\n\n- old\n',
    );
    const en = '## Unreleased\n\n- The built-in TorrServer is updated to MatriX.9\n';
    expect(promoteUnreleased(en, '0.30.1-beta.6', true)).toContain('## 0.30.1-beta.6\n');
    expect(() => promoteUnreleased(ru, '0.30.1-beta.5', false)).toThrow(/already present/);
    expect(() => promoteUnreleased('# Changes\n', '0.30.1-beta.6', false)).toThrow(/no Не выпущено/);
  });
});

describe('upstream auto-merge gate', () => {
  it('allows only the two bot branch prefixes', () => {
    expect(branchMayAutoMerge('chore/torrserver-MatriX.150')).toBe(true);
    expect(branchMayAutoMerge('chore/player2160-v0.2.26')).toBe(true);
    expect(branchMayAutoMerge('main')).toBe(false);
    expect(branchMayAutoMerge('chore/torrserver-')).toBe(false);
    expect(branchMayAutoMerge('feat/torrserver-MatriX.1')).toBe(false);
  });

  it('allow exits 1 for any other branch', () => {
    expect(() => execFileSync('node', ['scripts/upstream-gate.mjs', 'allow', 'main'], { encoding: 'utf8', stdio: 'pipe' })).toThrow();
    expect(execFileSync('node', ['scripts/upstream-gate.mjs', 'allow', 'chore/torrserver-MatriX.1'], { encoding: 'utf8' })).toBe('');
  });

  it('checks pass only when every check is done and none failed', () => {
    expect(checksVerdict([])).toBe('wait');
    expect(checksVerdict([{ name: 'build', state: 'SUCCESS' }, { name: 'android', state: 'PENDING' }])).toBe('wait');
    expect(checksVerdict([{ name: 'build', state: 'SUCCESS' }, { name: 'android', state: 'FAILURE' }])).toBe('fail');
    expect(checksVerdict([{ name: 'build', state: 'SUCCESS' }, { name: 'package', state: 'SKIPPED' }])).toBe('pass');
  });

  it('waits until every dispatched workflow has succeeded', () => {
    const ci = { name: 'CI', status: 'completed', conclusion: 'success', event: 'workflow_dispatch' };
    const desktopWait = { name: 'Desktop', status: 'in_progress', conclusion: '', event: 'workflow_dispatch' };
    const desktopOk = { name: 'Desktop', status: 'completed', conclusion: 'success', event: 'workflow_dispatch' };
    const desktopBad = { name: 'Desktop', status: 'completed', conclusion: 'failure', event: 'workflow_dispatch' };
    expect(runsVerdict([ci], ['CI', 'Desktop'])).toBe('wait');
    expect(runsVerdict([ci, desktopWait], ['CI', 'Desktop'])).toBe('wait');
    expect(runsVerdict([ci, desktopBad], ['CI', 'Desktop'])).toBe('fail');
    expect(runsVerdict([ci, desktopOk], ['CI', 'Desktop'])).toBe('pass');
    expect(runsVerdict([ci], ['CI'])).toBe('pass');
  });

  it('ignores runs parked on approval once the same workflow succeeded', () => {
    // The shape of PR 576: pull_request twins of CI and Desktop waiting on a human approval,
    // plus the runs the update workflow dispatched itself.
    const parked = { name: 'CI', status: 'completed', conclusion: 'action_required', event: 'pull_request' };
    const parkedDesktop = { name: 'Desktop', status: 'completed', conclusion: 'action_required', event: 'pull_request' };
    const ciOk = { name: 'CI', status: 'completed', conclusion: 'success', event: 'workflow_dispatch' };
    const desktopQueued = { name: 'Desktop', status: 'queued', conclusion: '', event: 'workflow_dispatch' };
    const desktopOk = { name: 'Desktop', status: 'completed', conclusion: 'success', event: 'workflow_dispatch' };
    expect(runsVerdict([parked, parkedDesktop, desktopQueued, ciOk], ['CI', 'Desktop'])).toBe('wait');
    expect(runsVerdict([parked, parkedDesktop, desktopOk, ciOk], ['CI', 'Desktop'])).toBe('pass');
    // With nothing dispatched yet, parked runs alone must not look like a green light.
    expect(runsVerdict([parked, parkedDesktop], ['CI', 'Desktop'])).toBe('wait');
    // A real failure still wins over an ignoring rule.
    expect(runsVerdict([parked, { name: 'CI', status: 'completed', conclusion: 'failure', event: 'workflow_dispatch' }], ['CI'])).toBe('fail');
  });

  it('needs the success to come from the run the updater dispatched', () => {
    // A green same-named run of another event must not stand in for the dispatched check: coverage
    // differs per event, and the workflow always starts CI and Desktop itself right before this gate.
    const parked = { name: 'CI', status: 'completed', conclusion: 'action_required', event: 'pull_request' };
    const pushed = { name: 'CI', status: 'completed', conclusion: 'success', event: 'push' };
    const scheduled = { name: 'CI', status: 'completed', conclusion: 'success', event: 'schedule' };
    expect(runsVerdict([parked, pushed], ['CI'])).toBe('wait');
    expect(runsVerdict([scheduled], ['CI'])).toBe('wait');
    expect(runsVerdict([parked, pushed, { name: 'CI', status: 'completed', conclusion: 'success', event: 'workflow_dispatch' }], ['CI'])).toBe('pass');
    // The dispatched run alone is enough, no parked twin has to be present at all.
    expect(runsVerdict([{ name: 'CI', status: 'completed', conclusion: 'success', event: 'workflow_dispatch' }], ['CI'])).toBe('pass');
  });

  it('lists the dispatched runs to trust, newest first, and none otherwise', () => {
    const full = { name: 'Desktop', status: 'completed', conclusion: 'success', event: 'workflow_dispatch', databaseId: 11, createdAt: '2026-12-02T00:00:00Z' };
    const older = { name: 'Desktop', status: 'completed', conclusion: 'success', event: 'workflow_dispatch', databaseId: 9, createdAt: '2026-12-01T22:00:00Z' };
    const parked = { name: 'Desktop', status: 'completed', conclusion: 'action_required', event: 'pull_request', databaseId: 12, createdAt: '2026-12-02T01:00:00Z' };
    const running = { name: 'Desktop', status: 'in_progress', conclusion: '', event: 'workflow_dispatch', databaseId: 13, createdAt: '2026-12-02T02:00:00Z' };
    // Newest first, so the caller can walk the list and take the first one that proves it was full.
    expect(dispatchedRunIds([older, full, parked, running], 'Desktop')).toEqual([11, 9]);
    expect(dispatchedRunIds([parked, running], 'Desktop')).toEqual([]);
    expect(dispatchedRunIds([full], 'CI')).toEqual([]);
    // A failed dispatch is not a trusted run either.
    expect(dispatchedRunIds([{ name: 'Desktop', status: 'completed', conclusion: 'failure', event: 'workflow_dispatch', databaseId: 14 }], 'Desktop')).toEqual([]);
    // gh run list names the id field databaseId; the API spelling is accepted too.
    expect(dispatchedRunIds([{ name: 'CI', status: 'completed', conclusion: 'success', event: 'workflow_dispatch', id: 77 }], 'CI')).toEqual([77]);
  });
});

describe('upstream ship script', () => {
  it('shellcheck is clean and both update workflows call it only for bot branches', () => {
    execFileSync('shellcheck', ['scripts/upstream-ship.sh'], { stdio: 'inherit' });
    for (const name of ['torrserver-update.yml', 'player2160-update.yml']) {
      const yml = readFileSync('.github/workflows/' + name, 'utf8');
      expect(yml).toContain('bash scripts/upstream-ship.sh');
      expect(yml).toContain('group: upstream-component-update');
      expect(yml).toContain('cancel-in-progress: false');
      expect(yml).not.toContain('HEAD:main');
    }
    const ship = readFileSync('scripts/upstream-ship.sh', 'utf8');
    expect(ship).toContain('gh workflow run release.yml');
    expect(ship).toContain('gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --auto --match-head-commit "$SHA"');
    expect(ship).toContain('gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --match-head-commit "$SHA"');
    expect(ship).toContain('--disable-auto');
    // Every expected workflow must have the run this updater dispatched, and for Desktop the run that
    // really built Windows packages is chosen by walking the candidates, not by taking the newest.
    expect(ship).toContain('node scripts/upstream-gate.mjs dispatched');
    expect(ship).toContain('built Windows packages');
    // Regression: node consumes the inherited stdin, so a `while read` loop over EXPECTED ran once and
    // silently skipped the Desktop packaging proof. The list must be iterated as an array.
    expect(ship).toContain('read -ra expected_workflows');
    expect(ship).not.toMatch(/while IFS= read -r wf/);
    // A transient lookup failure must keep the poll alive instead of aborting the release.
    expect(ship).toContain('jobs lookup failed with');
    expect(ship).toMatch(/pass\)\s*\n\s*if trust_runs; then/);
    // Success is the return status of trust_runs, not a non-empty string.
    expect(ship).toContain('trusted_ok=1');
    expect(ship).toContain('[ "$trusted_ok" != "1" ]');
  });
});
