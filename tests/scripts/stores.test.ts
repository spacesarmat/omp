import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
// @ts-ignore plain .mjs script
import { androidVersionCode, channelSkip, expectedChangelogs, fastlaneChangelog, matchingFixtures, parseReleaseTag, planRelease, pickChannelVersions, pruneVersionDirs, releaseFixture, renderRelease, userBullets } from '../../scripts/stores/lib.mjs';

const releaseYml = readFileSync('.github/workflows/release.yml', 'utf8').replace(/\r\n/g, '\n');
const desktopYml = readFileSync('.github/workflows/desktop.yml', 'utf8').replace(/\r\n/g, '\n');
const storesYml = readFileSync('.github/workflows/stores.yml', 'utf8').replace(/\r\n/g, '\n');

const v030 = JSON.parse(readFileSync('tests/fixtures/stores/0.30.0.json', 'utf8'));

// a fixture has no version field: the tag carries it, and so do the asset names the plan looks up
const at = (release: typeof v030, version: string) => ({
  ...release,
  tag: `v${version}`,
  assets: release.assets.map((asset: { name: string }) => ({ ...asset, name: asset.name.replace(/0\.30\.0/, version) })),
});

describe('parseReleaseTag', () => {
  it('accepts a stable v tag and a stable desktop tag', () => {
    expect(parseReleaseTag('v0.30.0')).toEqual({ tag: 'v0.30.0', version: '0.30.0', stable: true });
    expect(parseReleaseTag('desktop-0.30.0')).toEqual({ tag: 'desktop-0.30.0', version: '0.30.0', stable: true });
  });

  it('rejects betas, empty tags and tags with shell metacharacters', () => {
    expect(parseReleaseTag('v0.30.1-beta.13').stable).toBe(false);
    expect(parseReleaseTag('desktop-0.20.12-beta.2').stable).toBe(false);
    expect(parseReleaseTag('').stable).toBe(false);
    expect(parseReleaseTag('v0.30.0;rm').stable).toBe(false);
    expect(parseReleaseTag('v0.30.0 && true').stable).toBe(false);
  });
});

describe('androidVersionCode', () => {
  it('matches the phone versionCode slots', () => {
    expect(androidVersionCode('0.20.4-beta.1')).toBe(200401);
    expect(androidVersionCode('0.20.4')).toBe(200499);
    expect(androidVersionCode('0.30.0')).toBe(300099);
    expect(androidVersionCode('v0.30.1-beta.13')).toBe(300113);
    expect(androidVersionCode('nope')).toBe(0);
  });
});

describe('fastlane changelog', () => {
  const md = [
    '## 0.30.0',
    '',
    '- [tech] hidden',
    '- [phone] Phone line',
    '- Shared line',
    '',
    '## 0.29.0',
    '',
    '- older',
    '',
  ].join('\n');

  it('drops technical bullets and platform markers', () => {
    expect(userBullets(md, '0.30.0')).toEqual(['Phone line', 'Shared line']);
    expect(userBullets(md, '0.29.0')).toEqual(['older']);
    expect(userBullets(md, '9.9.9')).toEqual([]);
  });

  it('stays within 500 bytes and does not cut a utf-8 sequence', () => {
    const text = fastlaneChangelog('## 1.0.0\n\n- ' + 'ё'.repeat(400), '1.0.0');
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThanOrEqual(500);
    expect(text.length).toBeGreaterThan(0);
  });
});

describe('planRelease', () => {
  it('plans every store file from the stable v0.30.0 assets', () => {
    const notes = '## 0.30.0\n\n- [tech] hidden\n- Phone line\n';
    const plan = planRelease(v030, { changelog: notes, changelogEn: notes });
    expect(plan.skip).toBe('');
    expect(plan.version).toBe('0.30.0');
    expect(plan.files['bucket/omp.json']).toContain('efa559bb0929a6c675801edbf276dbe04b628bd4d0a35f0278378e157e2491b1');
    expect(plan.files['packaging/homebrew/Casks/omp.rb']).toContain('706c7966376f27117e07a34589403292258ec5e9f734755dee805bbcb82ffde0');
    expect(plan.files['packaging/homebrew/Casks/omp.rb']).toContain('b3a93a261f55c38c056d2d43e7d68366d569920a42e178976961df8c3f15e5c4');
    expect(plan.files['packaging/flatpak/com.spacesarmat.omp.desktop.yml']).toContain('567e10c5c64191b492848cf5b1e2ba3f6ea3a359562dd5801050c5fa06165778');
    expect(plan.files['packaging/flatpak/com.spacesarmat.omp.desktop.yml']).toContain('--talk-name=org.kde.StatusNotifierWatcher');
    const snap = plan.files['packaging/snap/snapcraft.yaml'];
    expect(snap).toContain("version: '0.30.0'");
    expect(snap).toContain('platforms:\n  amd64:');
    expect(snap).not.toContain('architectures:');
    const winget = plan.files['packaging/winget/manifests/s/Spacesarmat/OMP/0.30.0/Spacesarmat.OMP.installer.yaml'];
    expect(winget).toContain('PackageIdentifier: Spacesarmat.OMP');
    expect(winget).toContain('InstallerType: nullsoft');
    expect(winget).toContain('Scope: user');
    expect(winget).toContain('OMP-0.30.0-setup.exe');
    expect(winget).not.toContain('portable.exe');
    expect(plan.files['fastlane/metadata/android/en-US/changelogs/300099.txt']).toContain('Phone line');
    expect(plan.files['fastlane/metadata/android/ru-RU/changelogs/300099.txt']).toContain('Phone line');
  });

  it('skips a beta', () => {
    expect(planRelease({ ...v030, tag: 'v0.30.1-beta.1', prerelease: true }).skip).toMatch(/stable/);
  });

  it('plans the channels whose asset exists instead of cancelling them all', () => {
    // desktop.yml can leave the macOS job out (hosted runners are switched off), and a release can also be
    // published before the Windows installer lands
    const noMac = { ...v030, assets: v030.assets.filter((asset: { name: string }) => !asset.name.endsWith('.dmg')) };
    const macLinux = planRelease(noMac, { changelog: '', changelogEn: '' });
    expect(macLinux.skip).toBe('');
    expect(macLinux.platforms).toEqual({ windows: true, macos: false, linux: true });
    expect(macLinux.files['bucket/omp.json']).toBeTruthy();
    expect(macLinux.files['packaging/snap/snapcraft.yaml']).toBeTruthy();
    expect(macLinux.files['packaging/homebrew/Casks/omp.rb']).toBeUndefined();
    expect(macLinux.files['fastlane/metadata/android/en-US/changelogs/300099.txt']).toBeTruthy();

    const noSetup = { ...v030, assets: v030.assets.filter((asset: { name: string }) => !asset.name.endsWith('-setup.exe')) };
    const macLinuxOnly = planRelease(noSetup, { changelog: '', changelogEn: '' });
    expect(macLinuxOnly.skip).toBe('');
    expect(macLinuxOnly.platforms).toEqual({ windows: false, macos: true, linux: true });
    expect(macLinuxOnly.files['packaging/homebrew/Casks/omp.rb']).toBeTruthy();
    expect(macLinuxOnly.files['bucket/omp.json']).toBeUndefined();
    expect(Object.keys(macLinuxOnly.files).some((f) => f.includes('/winget/'))).toBe(false);
  });

  it('skips a stable release without any desktop artifact', () => {
    const plan = planRelease({ ...v030, assets: [] });
    expect(plan.skip).toMatch(/missing/);
    expect(plan.files).toEqual({});
    expect(plan.platforms).toEqual({ windows: false, macos: false, linux: false });
  });

  it('gates every store job on the platform it publishes', () => {
    const yml = storesYml.replace(/\r\n/g, '\n');
    const gate = (job: string, flag: string) => {
      const at = yml.indexOf(`  ${job}:\n`);
      expect(at, job).toBeGreaterThan(-1);
      expect(yml.slice(at, at + 200), job).toContain(`needs.update.outputs.${flag} == 'true'`);
    };
    gate('winget', 'windows');
    gate('scoop-bucket', 'windows');
    gate('homebrew-tap', 'macos');
    gate('snap', 'linux');
    gate('flathub', 'linux');
    expect(yml).toContain('windows: ${{ steps.plan.outputs.windows }}');
    expect(yml).toContain('macos: ${{ steps.plan.outputs.macos }}');
    expect(yml).toContain('linux: ${{ steps.plan.outputs.linux }}');
  });
});

describe('partial releases keep the channels they cannot publish', () => {
  it('prunes old version directories only for a channel that published', () => {
    const plan = { platforms: { windows: true, macos: false, linux: true } };
    expect(pruneVersionDirs(plan, ['0.30.4', '0.30.5'], '0.30.5', 'windows')).toEqual(['0.30.4']);
    expect(pruneVersionDirs(plan, ['0.30.4', '0.30.5'], '0.30.5', 'macos')).toEqual([]);
    // no Windows installer means the current WinGet manifests stay: deleting them would break the store PR
    expect(pruneVersionDirs({ platforms: { windows: false, macos: true, linux: true } }, ['0.30.4'], '0.30.5', 'windows')).toEqual([]);
    expect(pruneVersionDirs(null, ['0.30.4'], '0.30.5', 'windows')).toEqual([]);
  });

  it('picks the version of every channel from the newest fixture that published it', () => {
    const windowsRelease = at(v030, '0.30.4');
    const linuxOnlyRelease = {
      ...at(v030, '0.30.5'),
      assets: at(v030, '0.30.5').assets.filter((asset: { name: string }) => !asset.name.endsWith('-setup.exe')),
    };
    const beta = { ...at(v030, '0.30.6-beta.1'), prerelease: true };
    const render = (fixture: typeof v030) => renderRelease({ release: fixture, changelog: '', changelogEn: '' });
    const picks = pickChannelVersions([windowsRelease, linuxOnlyRelease, beta], render);
    // Windows stayed on the release that had an installer, Linux moved to the newer one that had none
    expect(picks.windows.version).toBe('0.30.4');
    expect(picks.linux.version).toBe('0.30.5');
    expect(picks.macos.version).toBe('0.30.5');
    expect(picks.android.version).toBe('0.30.5');
    expect(Object.keys(picks.windows.files).every((p) => p.includes('/winget/') || p === 'bucket/omp.json')).toBe(true);
    expect(picks.windows.files['packaging/flatpak/com.spacesarmat.omp.desktop.yml']).toBeUndefined();
    expect(picks.linux.files['packaging/snap/snapcraft.yaml']).toBeTruthy();
    // a beta publishes nothing
    expect(pickChannelVersions([beta], render).windows.version).toBe('');
    expect(pickChannelVersions([], render).linux).toEqual({ version: '', files: {} });
  });
  it('follows the version on disk when an older tag is published again', () => {
    const older = at(v030, '0.30.0');
    const newer = at(v030, '0.30.4');
    const render = (fixture: typeof v030) => renderRelease({ release: fixture, changelog: '', changelogEn: '' });
    // stores.yml allows a re-run of an old tag: the branch then carries that version, not the newest one
    const again = pickChannelVersions([older, newer], render, {
      windows: '0.30.0', macos: '0.30.0', linux: '0.30.0', android: '0.30.0',
    });
    expect(again.windows.version).toBe('0.30.0');
    expect(again.linux.version).toBe('0.30.0');
    expect(again.macos.version).toBe('0.30.0');
    // no hint - the newest fixture that published the channel wins
    expect(pickChannelVersions([older, newer], render).windows.version).toBe('0.30.4');
    // a hint for a version that publishes this channel nowhere falls back to the newest
    expect(pickChannelVersions([older, newer], render, { windows: '9.9.9' }).windows.version).toBe('0.30.4');
    // channels may sit on different versions after a partial release
    expect(pickChannelVersions([older, newer], render, { windows: '0.30.0', linux: '0.30.4' }).windows.version).toBe('0.30.0');
  });

  it('expects the Android changelog of every stable fixture, not of what is on disk', () => {
    const older = at(v030, '0.30.0');
    const newer = at(v030, '0.30.4');
    const beta = { ...at(v030, '0.30.6-beta.1'), prerelease: true };
    const paths = expectedChangelogs([older, newer, beta]);
    // both locales of both stable releases; a beta has no fastlane changelog of its own
    expect(paths).toEqual([
      'fastlane/metadata/android/en-US/changelogs/300099.txt',
      'fastlane/metadata/android/ru-RU/changelogs/300099.txt',
      'fastlane/metadata/android/en-US/changelogs/300499.txt',
      'fastlane/metadata/android/ru-RU/changelogs/300499.txt',
    ]);
    // deleting the newest file therefore still names it: the check cannot be silenced by removing it
    expect(paths).toContain('fastlane/metadata/android/en-US/changelogs/300499.txt');
    expect(expectedChangelogs([beta])).toEqual([]);
    expect(expectedChangelogs([])).toEqual([]);
  });
});

describe('channelSkip', () => {
  it('skips winget, snap and external taps when the secret or the listed flag is missing', () => {
    expect(channelSkip('winget', { token: '', listed: '' })).toMatch(/WINGET_TOKEN/);
    expect(channelSkip('winget', { token: 'present', listed: '' })).toMatch(/WINGET_LISTED/);
    expect(channelSkip('winget', { token: 'present', listed: 'true' })).toBe('');
    expect(channelSkip('snap', { token: '' })).toMatch(/SNAPCRAFT_STORE_CREDENTIALS/);
    expect(channelSkip('snap', { token: 'present' })).toBe('');
    expect(channelSkip('homebrew-tap', { token: '', repo: '' })).toMatch(/HOMEBREW_TAP/);
    expect(channelSkip('flathub', { token: '' })).toMatch(/FLATHUB_TOKEN/);
    expect(channelSkip('scoop-bucket', { token: '', repo: '' })).toMatch(/SCOOP_BUCKET/);
  });
});

describe('renderRelease', () => {
  it('returns the same map as planRelease', () => {
    const input = { release: v030, changelog: '- Phone line\n', changelogEn: '- Phone line\n' };
    expect(renderRelease(input)).toEqual(planRelease(v030, input).files);
  });
});

describe('matchingFixtures', () => {
  it('keeps only the stable fixture for the winget version on disk', () => {
    const next = { ...v030, tag: 'v0.31.0', publishedAt: '2026-12-01T00:00:00Z' };
    expect(matchingFixtures([v030, next], '0.30.0')).toEqual([v030]);
    expect(matchingFixtures([{ ...v030, tag: 'v0.30.1-beta.1' }], '0.30.1')).toEqual([]);
  });

  it('round-trips the checked-in v0.30.0 fixture', () => {
    expect(releaseFixture(v030, '0.30.0')).toEqual(v030);
  });
});

describe('store update scripts', () => {
  const update = readFileSync('scripts/stores/update.mjs', 'utf8');
  const external = readFileSync('scripts/stores/push-external.mjs', 'utf8');

  it('opens the PR even when a retry has nothing new to commit', () => {
    const dirtyAt = update.indexOf('if (!dirty)');
    const prAt = update.indexOf("['pr', 'create'");
    expect(dirtyAt).toBeGreaterThan(0);
    expect(prAt).toBeGreaterThan(dirtyAt);
    expect(update.slice(dirtyAt, prAt)).not.toContain('process.exit');
    expect(update).toContain('tests/fixtures/stores');
  });

  it('continues an existing external branch instead of recreating it', () => {
    execFileSync('node', ['--check', 'scripts/stores/push-external.mjs']);
    expect(external).toContain("['fetch', 'origin', branch]");
    expect(external).toContain('origin/${branch}');
    expect(external).not.toMatch(/^\s*return;/m);
    const dirtyAt = external.indexOf('if (!dirty)');
    const prAt = external.indexOf("['pr', 'create'");
    expect(prAt).toBeGreaterThan(dirtyAt);
    expect(external.slice(dirtyAt, prAt)).not.toContain('process.exit');
  });
});

describe('committed store files', () => {
  it('match the fixture for the winget version on disk', () => {
    const changelog = readFileSync('CHANGELOG.md', 'utf8');
    const changelogEn = readFileSync('CHANGELOG.en.md', 'utf8');
    const versions = readdirSync('packaging/winget/manifests/s/Spacesarmat/OMP');
    expect(versions).toEqual(['0.30.4']);
    const fixtures = readdirSync('tests/fixtures/stores')
      .filter((name: string) => name.endsWith('.json'))
      .map((name: string) => JSON.parse(readFileSync(`tests/fixtures/stores/${name}`, 'utf8')));
    const matches = matchingFixtures(fixtures, versions[0]);
    expect(matches).toHaveLength(1);
    const files = renderRelease({ release: matches[0], changelog, changelogEn });
    const bad: string[] = [];
    for (const [path, body] of Object.entries(files) as [string, string][]) {
      const onDisk = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
      if (onDisk !== body) bad.push(path);
      if (/[\u2010-\u2015\u2212]/.test(body)) bad.push(`${path} dash`);
    }
    expect(bad).toEqual([]);
  });
});

describe('store workflows', () => {
  it('publishes Izzy ABI names beside the existing APK names', () => {
    const build = releaseYml.slice(releaseYml.indexOf('Build signed Android APKs'), releaseYml.indexOf('Homebrew Channel files'));
    expect(build).toContain('cp "$OUT/"*arm64-v8a*.apk "build/OMP-${VERSION}-arm64.apk"');
    expect(build).toContain('cp "$OUT/"*arm64-v8a*.apk "build/OMP-${VERSION}-arm64-v8a.apk"');
    expect(build).toContain('cp "$OUT/"*armeabi-v7a*.apk "build/OMP-${VERSION}-armv7.apk"');
    expect(build).toContain('cp "$OUT/"*armeabi-v7a*.apk "build/OMP-${VERSION}-armeabi-v7a.apk"');
    const step = releaseYml.slice(releaseYml.indexOf('Create GitHub release'), releaseYml.indexOf('Publish update feed'));
    expect(step).toContain('"$APK64ABI" "$APK32ABI"');
  });

  it('queues store updates without failing the release or the desktop publish', () => {
    const queue = releaseYml.slice(releaseYml.indexOf('- name: Queue store updates'));
    expect(queue).toContain('node scripts/stores/queue-stores.mjs');
    expect(queue).toContain('stores.yml did not start');
    expect(queue).not.toContain('exit 1');
    const desktop = desktopYml.slice(desktopYml.indexOf('\n  queue-stores:'));
    expect(desktop).toContain("github.event.inputs.publish == 'true'");
    expect(desktop).toContain('node scripts/stores/queue-stores.mjs');
    expect(desktop).not.toContain('exit 1');
  });

  it('skips winget and snap cleanly when their secrets are missing', () => {
    expect(storesYml).toContain('WINGET_TOKEN');
    expect(storesYml).toContain('WINGET_LISTED');
    expect(storesYml).toContain('SNAPCRAFT_STORE_CREDENTIALS');
    expect(storesYml).toContain('::notice::');
    expect(storesYml).toContain('vedantmgoyal9/winget-releaser@b7370d4d152efdce803a26cc6ca9eee58cb2ad54');
    expect(storesYml).toContain("-setup\\.exe$");
    expect(storesYml).toContain('lxd init --minimal');
    const snap = storesYml.slice(storesYml.indexOf('\n  snap:'));
    expect(snap).toContain("steps.gate.outputs.skip != 'true'");
    expect(snap.indexOf('snapcraft')).toBeGreaterThan(snap.indexOf('SNAPCRAFT_STORE_CREDENTIALS'));
  });
});

describe('validate script', () => {
  it('accepts the committed store tree', () => {
    const out = execFileSync('node', ['scripts/stores/validate.mjs'], { encoding: 'utf8' });
    expect(out).toMatch(/ok/);
  });
});
