// The policy promises that the «Синхронизация» switch stops sending titles and positions (and the store review
// asked for the promise to be true before it is published). Local saving and the TorrServer mark stay as they were.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn((..._args: unknown[]) => Promise.resolve({ status: 200, text: '{}' })));
const get = vi.hoisted(() => vi.fn(() => Promise.resolve({ status: 200, text: '{}' })));
const signed = vi.hoisted(() => ({ on: true }));

vi.mock('../../src/billing/client', () => ({
  billingGet: (...a: unknown[]) => (get as (...x: unknown[]) => unknown)(...a),
  billingPost: (...a: unknown[]) => (post as (...x: unknown[]) => unknown)(...a),
}));
vi.mock('../../src/billing/tokens', () => ({
  // the real helper waits for an access token first, so its callback runs a tick after the call: exactly the
  // window where the switch can flip
  withDeviceToken: (_ctx: unknown, fn: (h: { [k: string]: string }) => Promise<unknown>) => Promise.resolve().then(() => fn({})),
}));
vi.mock('../../src/billing/session', () => ({ billingSession: () => (signed.on ? { accessToken: 'a', refreshToken: 'r' } : null), deviceId: () => 'dev-1' }));

import { fetchProgress, pushProgress, setProgressContext } from '../../src/viewer/progressSync';
import { setSyncEnabled } from '../../src/store/deviceDb';
import type { SourceContext } from '../../src/sources/types';

const ctx = { http: () => Promise.resolve({ status: 200, text: '{}' }), client: null } as unknown as SourceContext;
const row = { titleKey: 'dune-2021', episodeKey: 's01e01', positionSec: 300, durationSec: 3000, title: 'Dune (2021)', label: 'S01E01' };

describe('progress sync follows the Sync switch', () => {
  beforeEach(() => {
    post.mockClear();
    get.mockClear();
    signed.on = true;
    setProgressContext(() => ctx);
  });

  afterEach(() => {
    setSyncEnabled(true);
    setProgressContext(null);
  });

  it('sends the position while sync is on', async () => {
    setSyncEnabled(true);
    pushProgress(row);
    await Promise.resolve();
    await Promise.resolve();
    expect(post).toHaveBeenCalled();
    const url = post.mock.calls[0][1];
    expect(String(url)).toContain('/v1/progress');
  });

  it('sends nothing after sync is turned off', async () => {
    setSyncEnabled(false);
    pushProgress(row);
    await Promise.resolve();
    await Promise.resolve();
    expect(post).not.toHaveBeenCalled();
    expect(await fetchProgress('dune-2021', '')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('drops a call whose token was still resolving when the switch flipped', async () => {
    setSyncEnabled(true);
    pushProgress(row);
    const fetching = fetchProgress('dune-2021', 's01e01');
    // the switch moves before the token promise settles
    setSyncEnabled(false);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(post).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(await fetching).toBeNull();
  });

  it('still skips the call without a session', () => {
    setSyncEnabled(true);
    signed.on = false;
    pushProgress(row);
    expect(post).not.toHaveBeenCalled();
    signed.on = true;
  });
});
