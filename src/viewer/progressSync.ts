// Playback position for a signed-in account, so another device can offer «Продолжить с мм:сс».
// No context or no session: the call is skipped and local progress stays as it was.
import { billingGet, billingPost } from '../billing/client';
import { billingSession } from '../billing/session';
import { deviceId } from '../billing/session';
import { withDeviceToken } from '../billing/tokens';
import { syncEnabled } from '../store/deviceDb';
import { nativeSourceHttp } from '../platform/androidNative';
import type { SourceContext } from '../sources/types';
import { episodeProgressKey, progressTitleKey } from './tracks';

export interface RemoteProgress {
  positionSec: number;
  durationSec: number;
  updatedAt: number;
  otherDevice: boolean;
  label: string;
  episodeKey: string;
}

export interface ProgressPush {
  titleKey: string;
  episodeKey: string;
  positionSec: number;
  durationSec: number;
  title: string;
  label: string;
  writerSeq?: number;
}

let contextOf: () => SourceContext | null = defaultContext;

function defaultContext(): SourceContext | null {
  const http = nativeSourceHttp();
  if (!http) return null;
  return { http: http, client: null };
}

/** The phone passes its source context. Android TV uses the native HTTP client. */
export function setProgressContext(fn: (() => SourceContext | null) | null): void {
  contextOf = fn || defaultContext;
}

export function progressContext(): SourceContext | null {
  return contextOf();
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseInt(v, 10) : 0;
  return isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function parseProgressBody(text: string): RemoteProgress | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { [k: string]: unknown };
    if (!v || v.error) return null;
    const positionSec = num(v.positionSec);
    if (positionSec <= 0) return null;
    return {
      positionSec: positionSec,
      durationSec: num(v.durationSec),
      updatedAt: num(v.updatedAt),
      otherDevice: v.otherDevice === true,
      label: typeof v.label === 'string' ? v.label : '',
      episodeKey: typeof v.episodeKey === 'string' ? v.episodeKey : '',
    };
  } catch (e) {
    return null;
  }
}

/**
 * Remote position wins when it is another device and it is clearly further along.
 * The same device, or a remote that is behind, keeps the local second.
 */
export interface ContinueChoice {
  sec: number;
  other: boolean;
  /** Episode of the stored row when it should move the card. Empty when there is nothing to move to. */
  episodeKey: string;
  /** Seconds for that episode. The card applies them only after the file is found. */
  remoteSec: number;
}

/**
 * Same-device and other-device rows both keep their episode key.
 * Seconds of a different episode stay off the file on screen until that episode is found.
 */
export function continueChoice(localEpisodeKey: string, localSec: number, remote: RemoteProgress | null): ContinueChoice {
  const remoteKey = remote && remote.episodeKey ? remote.episodeKey : '';
  const same = !remoteKey || remoteKey === localEpisodeKey;
  const sec = same ? pickContinue(localSec, remote) : localSec > 0 ? localSec : 0;
  const other = !!(same && remote && remote.otherDevice && sec === remote.positionSec && sec > localSec);
  const usable = !!(remote && remote.positionSec >= 15 && remoteKey);
  return {
    sec: sec,
    other: other,
    episodeKey: usable ? remoteKey : '',
    remoteSec: usable ? remote.positionSec : 0,
  };
}

export function pickContinue(localSec: number, remote: RemoteProgress | null): number {
  const local = localSec > 0 ? localSec : 0;
  if (!remote || !remote.otherDevice) return local;
  if (remote.positionSec < 15) return local;
  if (remote.positionSec > local + 10) return remote.positionSec;
  return local;
}

export function fetchProgress(titleKey: string, episodeKey: string): Promise<RemoteProgress | null> {
  const ctx = progressContext();
  // the switch in Settings is the promise the policy makes: with it off no title leaves the phone either way
  if (!ctx || !billingSession() || !titleKey || !syncEnabled()) return Promise.resolve(null);
  const q = '/v1/progress?titleKey=' + encodeURIComponent(titleKey) + '&episodeKey=' + encodeURIComponent(episodeKey || '');
  return withDeviceToken(ctx, (headers) => {
    // the switch can flip while the access token is being refreshed, so it is checked again right before the call
    if (!syncEnabled()) return Promise.resolve({ status: 0, text: '', url: '' });
    return billingGet(ctx, q, { headers: headers, timeoutMs: 8000 });
  }).then(
    (res) => (res.status >= 200 && res.status < 300 ? parseProgressBody(res.text) : null),
    () => null,
  );
}

export function pushProgress(row: ProgressPush): void {
  const ctx = progressContext();
  // local saving and the TorrServer mark stay untouched: only the server copy follows the Sync switch
  if (!ctx || !billingSession() || !syncEnabled()) return;
  if (!row.titleKey || !row.episodeKey) return;
  if (!(row.positionSec >= 0)) return;
  const body: { [k: string]: string } = {
    titleKey: row.titleKey,
    episodeKey: row.episodeKey,
    positionSec: String(Math.floor(row.positionSec)),
    durationSec: String(Math.floor(row.durationSec > 0 ? row.durationSec : 0)),
    title: (row.title || '').slice(0, 180),
    label: (row.label || '').slice(0, 80),
    writerSeq: String(row.writerSeq || 0),
    deviceId: deviceId(),
  };
  withDeviceToken(ctx, (headers) => {
    // same for the push: a call queued before the switch flipped, and the 401 retry, must not overtake it
    if (!syncEnabled()) return Promise.resolve({ status: 0, text: '', url: '' });
    return billingPost(ctx, '/v1/progress', body, { headers: headers, timeoutMs: 8000 });
  }).then(
    () => undefined,
    () => undefined,
  );
}

export function progressIdentity(title: string, path: string, film: boolean): { titleKey: string; episodeKey: string } {
  return { titleKey: progressTitleKey(title), episodeKey: episodeProgressKey(path, film) };
}
