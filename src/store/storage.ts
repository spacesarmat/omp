function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch (e) {
    // storage unavailable
  }
}

export function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Reads JSON from localStorage; corrupt or invalid values are removed and replaced by the fallback. */
export function loadJson<T>(key: string, fallback: T, isValid?: (v: unknown) => boolean): T {
  let raw: string | null;
  try {
    raw = localStorage.getItem(key);
  } catch (e) {
    return fallback;
  }
  if (raw === null) return fallback;
  try {
    const v = JSON.parse(raw);
    if (isValid && !isValid(v)) {
      removeKey(key);
      return fallback;
    }
    return v as T;
  } catch (e) {
    removeKey(key);
    return fallback;
  }
}

/**
 * Writes JSON to localStorage. A refused write (a full storage, a private mode) is not an error the caller can
 * fix, so the app keeps running from memory - but the key is remembered: silently losing the library, the
 * subscription findings or the pairing on the next restart left nobody, not even the log, with a clue.
 * Returns whether the value is now in storage.
 */
export function saveJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    noteFailure(key);
    return false;
  }
}

const FAILED_MAX = 12;
const failedKeys: string[] = [];
let failedListener: ((keys: string[]) => void) | null = null;

function noteFailure(key: string): void {
  if (failedKeys.indexOf(key) >= 0) return;
  failedKeys.push(key);
  if (failedKeys.length > FAILED_MAX) failedKeys.shift();
  if (failedListener) failedListener(storageFailures());
}

/** The keys that could not be written this session, first failure first. */
export function storageFailures(): string[] {
  return failedKeys.slice();
}

/**
 * Watches write failures (the log records them; clearing means the keys are forgotten until the next failure).
 * Registering with failures already known replays them, so a late listener still reports them.
 */
export function onStorageFailure(fn: ((keys: string[]) => void) | null): void {
  failedListener = fn;
  if (fn && failedKeys.length) fn(storageFailures());
}
