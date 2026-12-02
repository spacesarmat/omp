/** Crash groups. Reports are scrubbed again on the server. No magnets, tokens or IPs are kept. */
import { createHash } from 'node:crypto';
import { deviceKey, redactText } from './desk.mjs';

const CAP_GROUPS = 200;
/** Full reports (logs and a screenshot) live in one ring shared by all groups. */
const CAP_REPORTS = 40;
/** Per group we also keep a light sample on the group itself, so a spike cannot hide another group's stack. */
const CAP_OCCURRENCES = 12;
const STACK_SAMPLE = 2000;
const HOUR = 60 * 60 * 1000;
const TREND_HOURS = 24;

export function crashFingerprint(message, stack) {
  const lines = String(stack || message || '')
    .split('\n')
    .slice(0, 8)
    .map((l) => l.replace(/:\d+:\d+/g, '').replace(/\d+/g, '#'))
    .join('\n');
  return createHash('sha256').update(lines).digest('hex').slice(0, 16);
}

function versionLess(a, b) {
  const pa = String(a || '').split(/[.-]/).map((x) => Number(x) || 0);
  const pb = String(b || '').split(/[.-]/).map((x) => Number(x) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0;
  }
  return false;
}

export function ingestCrash(state, raw, now) {
  const message = redactText(raw.message || '').slice(0, 500);
  const stack = redactText(raw.stack || '').slice(0, 4000);
  const logs = redactText(raw.logs || '').slice(0, 60000);
  const comment = redactText(raw.comment || '').slice(0, 1000);
  const kind = String(raw.kind || 'error').slice(0, 24);
  const id = crashFingerprint(message, stack);
  const version = String(raw.version || '').slice(0, 40);
  const platform = String(raw.platform || '').slice(0, 24);
  const device = String(raw.device || '').slice(0, 16);
  const groups = (state.crashGroups || []).slice();
  let group = groups.find((g) => g.id === id);
  let alert = '';
  if (!group) {
    group = {
      id,
      status: 'new',
      count: 0,
      devices: [],
      versions: [],
      firstAt: now,
      lastAt: now,
      title: message.slice(0, 140) || 'сбой',
      regression: false,
      recent: [],
      stack: stack.slice(0, STACK_SAMPLE),
      comment: '',
      kind,
      platforms: [],
      hourly: [],
      occurrences: [],
    };
    groups.push(group);
    alert = 'new';
  }
  let newest = '';
  const known = group.versions || [];
  for (let i = 0; i < known.length; i++) {
    if (!newest || versionLess(newest, known[i])) newest = known[i];
  }
  if (group.status === 'fixed' && version && versionLess(newest, version)) {
    group.status = 'new';
    group.regression = true;
    alert = 'regression';
  }
  group.count += 1;
  group.lastAt = now;
  if (version && group.versions.indexOf(version) < 0) group.versions.push(version);
  if (device && group.devices.indexOf(device) < 0 && group.devices.length < 200) group.devices.push(device);
  group.recent = (group.recent || []).concat([now]).filter((t) => now - t < 15 * 60 * 1000).slice(-30);
  if (!alert && group.recent.length >= 8) alert = 'spike';
  const shot = String(raw.screenshot || '');
  const report = {
    id: id + ':' + now + ':' + group.count,
    groupId: id,
    at: now,
    version,
    platform,
    device,
    message,
    stack,
    logs,
    comment,
    crumbs: redactText(Array.isArray(raw.crumbs) ? raw.crumbs.join('\n') : raw.crumbs || '').slice(0, 4000),
    screenshot: shot.length > 0 && shot.length <= 120000 ? shot : '',
    kind,
  };
  // Newest wins for the stack and the kind, the comment only ever fills in: a later silent crash must not
  // erase what a person wrote by hand.
  if (stack) group.stack = stack.slice(0, STACK_SAMPLE);
  group.kind = kind;
  if (comment) group.comment = comment.slice(0, 1000);
  group.platforms = bumpPlatform(group.platforms, platform || '?');
  group.hourly = bumpHour(group.hourly, now);
  group.occurrences = (group.occurrences || [])
    .concat([{ id: report.id, at: now, version, platform, device, kind }])
    .slice(-CAP_OCCURRENCES);
  const crashReports = (state.crashReports || []).concat([report]).slice(-CAP_REPORTS);
  const crashGroups = groups.slice(-CAP_GROUPS);
  return { state: { ...state, crashGroups, crashReports }, alert, group };
}

/** Counts per platform. An array, not a map: the platform string comes from the device. */
function bumpPlatform(rows, name) {
  const out = (rows || []).slice();
  for (let i = 0; i < out.length; i++) {
    if (out[i].p === name) {
      out[i] = { p: name, n: out[i].n + 1 };
      return out;
    }
  }
  out.push({ p: name, n: 1 });
  if (out.length <= 12) return out;
  return out.sort((a, b) => b.n - a.n).slice(0, 12);
}

/** Crash count per hour of the last day, oldest bucket first. Gaps are dropped, not zero-filled. */
function bumpHour(rows, now) {
  const hour = Math.floor(now / HOUR) * HOUR;
  const out = (rows || []).filter((r) => r && r.t > hour - TREND_HOURS * HOUR).map((r) => ({ t: r.t, v: r.v }));
  const last = out[out.length - 1];
  if (last && last.t === hour) last.v += 1;
  else out.push({ t: hour, v: 1 });
  return out;
}

/**
 * Saved buckets cut against the reading time. bumpHour trims only when the same group crashes again, so a
 * group that went quiet a week ago would still show that week's hours under a caption about the last day.
 */
export function freshHourly(group, now) {
  const hour = Math.floor(now / HOUR) * HOUR;
  return (group.hourly || []).filter((r) => r && r.t > hour - TREND_HOURS * HOUR);
}


export function setCrashStatus(state, id, status) {
  const allowed = ['new', 'progress', 'fixed', 'ignored'];
  if (allowed.indexOf(status) < 0) return { state, error: 'bad_status' };
  let found = false;
  const crashGroups = (state.crashGroups || []).map((g) => {
    if (g.id !== id) return g;
    found = true;
    return { ...g, status, regression: status === 'fixed' || status === 'ignored' ? false : g.regression };
  });
  if (!found) return { state, error: 'not_found' };
  return { state: { ...state, crashGroups }, error: '' };
}

export function crashDraft(group) {
  if (!group) return '';
  const platforms = (group.platforms || []).map((r) => r.p + ' x' + r.n).join(', ');
  return (
    'Сбой OMP ' + (group.title || group.id) +
    '\n\nГруппа: ' + group.id +
    '\nСтатус: ' + group.status +
    '\nРаз: ' + group.count +
    '\nУстройства: ' + (group.devices || []).length +
    '\nВерсии: ' + (group.versions || []).join(', ') +
    (platforms ? '\nПлатформы: ' + platforms : '') +
    (group.kind ? '\nТип: ' + group.kind : '') +
    (group.regression ? '\nРегрессия: да' : '') +
    (group.comment ? '\nСлова пользователя: ' + group.comment : '') +
    '\n\nЧто случилось:\n'
  );
}

/** Newest full report of a group, or the one an admin picked by id. Null once the ring evicted it. */
export function crashReport(state, groupId, reportId) {
  const rows = (state.crashReports || []).filter((r) => r.groupId === groupId);
  if (reportId) return rows.filter((r) => r.id === reportId).slice(-1)[0] || null;
  return rows.slice(-1)[0] || null;
}

/** The group's own light samples plus whether each full report is still in the ring. Newest first. */
export function crashDetail(state, id) {
  const group = (state.crashGroups || []).find((g) => g.id === id) || null;
  if (!group) return { group: null, occurrences: [] };
  const stored = new Map((state.crashReports || []).filter((r) => r.groupId === id).map((r) => [r.id, r]));
  const occurrences = (group.occurrences || [])
    .slice()
    .reverse()
    .map((o) => {
      const report = stored.get(o.id);
      return {
        id: o.id,
        at: o.at,
        version: o.version,
        platform: o.platform,
        device: o.device,
        kind: o.kind,
        full: !!report,
        shot: !!(report && report.screenshot),
      };
    });
  return { group, occurrences };
}

/**
 * Height, width and the presence of a start-of-scan segment from a JPEG. Hints from libjpeg-turbo: any
 * number of 0xFF fill bytes may precede a marker code, and a file without SOS carries no pixel data,
 * so it cannot be shown even though its header looks correct.
 * @returns {{w: number, h: number}|null}
 */
function jpegInfo(buf) {
  let i = 2;
  let w = 0;
  let h = 0;
  while (i + 1 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    while (i + 1 < buf.length && buf[i + 1] === 0xff) i++;
    const marker = buf[i + 1];
    // 0x00 is a stuffed byte inside the scan, D0-D7 are RST markers, C0 is SOI itself.
    if (marker === 0x00 || marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xda) return w > 0 && h > 0 ? { w, h } : null;
    if (i + 9 >= buf.length) return null;
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) return null;
    // C0..CF except C4 (DHT), C8 (JPG) and CC (DAC) are start-of-frame segments.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      h = buf.readUInt16BE(i + 5);
      w = buf.readUInt16BE(i + 7);
    }
    i += 2 + len;
  }
  return null;
}

/** Decoded pixel budget for an untrusted image that an administrator's browser has to render. */
const SHOT_MAX_PIXELS = 20 * 1000 * 1000;
const SHOT_MAX_SIDE = 8192;

function withinBudget(w, h) {
  return w > 0 && h > 0 && w <= SHOT_MAX_SIDE && h <= SHOT_MAX_SIDE && w * h <= SHOT_MAX_PIXELS;
}
/**
 * A stored screenshot as image bytes. The field is a data URL from the device, so nothing is served
 * before the payload actually decodes to a PNG or a JPEG within the pixel budget: an admin page must
 * not render arbitrary bytes or an image of an absurd size that the phone sent.
 * @returns {{buf: Buffer, type: string}|null}
 */
export function crashShotBytes(state, groupId, reportId) {
  const rows = (state.crashReports || []).filter((r) => r.groupId === groupId && (!reportId || r.id === reportId));
  const report = rows.slice(-1)[0];
  const raw = report && report.screenshot ? String(report.screenshot) : '';
  const m = raw.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const body = m[2];
  if (body.length > 120000) return null;
  let buf;
  try {
    buf = Buffer.from(body, 'base64');
  } catch {
    return null;
  }
  if (!buf || buf.length < 24) return null;
  // Bound the decoded payload too: the browser has to decode what it is given, and an image of an
  // absurd size costs the admin page even when the stored text was within limits.
  if (buf.length > 90000) return null;
  // Signature alone is not enough: bytes that only start like an image would be served as one and the
  // admin would see a broken picture. PNG needs its full 8-byte signature, IHDR first with non-zero
  // dimensions, at least one IDAT (a PNG without pixel data is not an image) and an IEND trailer;
  // JPEG needs SOI followed by a marker segment and an EOI trailer.
  const png =
    buf.readUInt32BE(0) === 0x89504e47 &&
    buf.readUInt32BE(4) === 0x0d0a1a0a &&
    buf.toString('latin1', 12, 16) === 'IHDR' &&
    buf.includes('IDAT', 0, 'latin1') &&
    buf.includes('IEND', buf.length - 16, 'latin1');
  if (png && withinBudget(buf.readUInt32BE(16), buf.readUInt32BE(20))) return { buf, type: 'image/png' };
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
  if (jpeg) {
    const dims = jpegInfo(buf);
    if (dims && withinBudget(dims.w, dims.h)) return { buf, type: 'image/jpeg' };
  }
  return null;
}

/** Accounts behind a group's device keys, through the same registry the devices tab uses. */
export function crashAffectedUsers(group, registry, accounts) {
  if (!group || !(group.devices || []).length) return [];
  const wanted = new Set(group.devices);
  const byId = new Map((accounts || []).map((a) => [a.id, a]));
  const out = [];
  const seen = new Set();
  const rows = registry && typeof registry.values === 'function' ? Array.from(registry.values()) : [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const key = deviceKey(String(r.device_id || ''));
    if (!wanted.has(key) || seen.has(key)) continue;
    seen.add(key);
    const acc = byId.get(r.account_id) || {};
    out.push({
      deviceId: key.slice(0, 8),
      accountId: String(r.account_id || ''),
      who: String(acc.telegramUsername || acc.telegramId || acc.email || ''),
      lastSeenAt: Number(r.last_seen_at) || 0,
    });
    if (out.length >= 50) break;
  }
  return out;
}

export function crashLogText(report, group) {
  if (report) return [report.message, report.stack, report.crumbs, report.logs].filter(Boolean).join('\n\n');
  if (!group) return '';
  // Not the stack of the case that was picked: its full report left the ring, only the group's last one stayed.
  return ['Полного лога этого случая нет, в кольце его репорт вытеснен. Ниже сохранённый стек группы (последний приехавший).', group.title, group.comment, group.stack].filter(Boolean).join('\n\n');
}

export function versionSummary(versions) {
  const map = new Map();
  const rows = versions || {};
  const keys = Object.keys(rows);
  for (let i = 0; i < keys.length; i++) {
    const v = rows[keys[i]];
    const key = (v.platform || '?') + ' ' + (v.version || '?');
    map.set(key, (map.get(key) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 30);
}

export function betaCohort(deviceId, percent) {
  const pct = Math.max(0, Math.min(100, Math.floor(Number(percent) || 0)));
  if (pct >= 100) return true;
  if (pct <= 0) return false;
  const n = parseInt(createHash('sha256').update(String(deviceId || '')).digest('hex').slice(0, 8), 16);
  return n % 100 < pct;
}

export function broadcastAudience(state, segment, now) {
  const accounts = state.accounts || [];
  const subs = state.subscriptions || [];
  const active = new Set(subs.filter((s) => s.paidUntil > now).map((s) => s.accountId));
  const out = [];
  for (let i = 0; i < accounts.length; i++) {
    const a = accounts[i];
    if (!a.telegramId) continue;
    if (segment === 'active' && !active.has(a.id)) continue;
    if (segment === 'lapsed' && active.has(a.id)) continue;
    out.push(String(a.telegramId));
  }
  return out;
}

export function loginNote(state, row) {
  const loginJournal = (state.loginJournal || []).concat([row]).slice(-200);
  return { ...state, loginJournal };
}
