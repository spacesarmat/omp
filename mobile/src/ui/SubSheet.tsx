import { useState } from 'preact/hooks';
import { Sheet } from './Sheet';
import { Icon } from './Icon';
import { showToast } from './toast';
import { qualityLabels, gbText } from '../monitor/text';
import { t, tp } from '../../../src/i18n';
import { askNotifyOnce, reloadMonitor } from '../monitor/ui';
import { askConfirm, askSaveChoice } from './confirm';
import { addSubscription, loadSubs, removeSubscription, updateSubscription } from '../../../src/monitor/subs';
import { dropQueuedFor, reportSubscriptionOff } from '../../../src/monitor/subsReport';
import { phoneSourceContext } from '../searchContext';
import type { SubQuality, Subscription, SubscriptionInput } from '../../../src/monitor/types';
import { allSources } from '../../../src/sources/registry';
import { enabledSources } from '../../../src/sources/store';
import { subsLimitReached } from '../../../src/monitor/limit';
import { SubsLimitSheet } from './SubsLimitSheet';
import { TextField } from './TextField';

const CHECK = 'M5 12l5 5l9-10';
const CHEVRON = 'M9 6l6 6-6 6';

/** Integer ≥ 1, or undefined for an empty field; null when invalid. */
export function parseSeeds(v: string): number | undefined | null {
  const s = v.trim();
  if (!s) return undefined;
  if (!/^\d+$/.test(s)) return null;
  const n = parseInt(s, 10);
  return n >= 1 ? n : null;
}

/** Number > 0 (comma or dot), or undefined for an empty field; null when invalid. */
export function parseGb(v: string): number | undefined | null {
  const s = v.trim().replace(',', '.');
  if (!s) return undefined;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = parseFloat(s);
  return n > 0 ? n : null;
}

/**
 * «Подписка»: create (no `sub`; `initial` prefills, e.g. from the search) or edit / delete `sub`. Changing the query or
 * the filters makes the next check silent (it only remembers what is there), like the first one.
 */
export function SubSheet(p: {
  sub?: Subscription;
  initial?: Partial<SubscriptionInput>;
  onClose: () => void;
  onSaved?: (s: Subscription) => void;
  onDeleted?: () => void;
}) {
  const base: Partial<SubscriptionInput> = p.sub || p.initial || {};
  const [query, setQuery] = useState(base.query || '');
  const [quality, setQuality] = useState<SubQuality>(base.quality || '');
  const [seeds, setSeeds] = useState(base.minSeeds ? String(base.minSeeds) : '');
  const [size, setSize] = useState(base.maxSizeGb ? gbText(base.maxSizeGb) : '');
  const [sources, setSources] = useState<string[] | null>(base.sources === undefined ? null : base.sources);
  const [notify, setNotify] = useState(base.notify !== false);
  const [notifyTelegram, setNotifyTelegram] = useState(base.notifyTelegram === true);
  const [better, setBetter] = useState(base.better === true);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  // without the OMP subscription a new one past the cap is refused before the form (limit.ts)
  const [limited, setLimited] = useState(() => !p.sub && subsLimitReached());

  const all = allSources();
  const enabledIds = enabledSources(all).map((s) => s.id);
  const selected = sources || enabledIds;
  const nameOf = (id: string) => (all.filter((s) => s.id === id)[0] || { name: id }).name;
  const sourcesLabel =
    sources === null
      ? t('monitor.sub.allEnabled')
      : sources.length <= 2
        ? sources.map(nameOf).join(', ') || t('monitor.sub.noneChosen')
        : tp('monitor.sub.sourcesN', sources.length);

  const toggleSource = (id: string) => {
    const next = selected.indexOf(id) >= 0 ? selected.filter((x) => x !== id) : selected.concat([id]);
    setSources(all.map((s) => s.id).filter((x) => next.indexOf(x) >= 0));
  };

  const sameList = (a: string[] | null, b: string[] | null) => {
    if (a === null || b === null) return a === b;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  };
  const dirty = () => {
    const q = query.replace(/\s+/g, ' ').trim();
    const origSources = base.sources === undefined ? null : base.sources;
    return q !== (base.query || '').replace(/\s+/g, ' ').trim()
      || quality !== (base.quality || '')
      || seeds !== (base.minSeeds ? String(base.minSeeds) : '')
      || size !== (base.maxSizeGb ? gbText(base.maxSizeGb) : '')
      || notify !== (base.notify !== false)
      || notifyTelegram !== (base.notifyTelegram === true)
      || better !== (base.better === true)
      || !sameList(sources, origSources);
  };
  const save = () => {
    const q = query.replace(/\s+/g, ' ').trim();
    if (!q) { setError(t('monitor.sub.errQuery')); return false; }
    const minSeeds = parseSeeds(seeds);
    if (minSeeds === null) { setError(t('monitor.sub.errSeeds')); return false; }
    const maxSizeGb = parseGb(size);
    if (maxSizeGb === null) { setError(t('monitor.sub.errSize')); return false; }
    if (sources !== null && !sources.length) { setError(t('monitor.sub.errSources')); return false; }
    setError('');
    const input: SubscriptionInput = { query: q, quality, sources, notify, notifyTelegram, minSeeds, maxSizeGb, better };
    let saved: Subscription | null;
    if (p.sub) {
      saved = updateSubscription(p.sub.id, input);
      // billing must stop announcing a subscription whose switch was just turned off
      if (saved && p.sub.notifyTelegram === true && notifyTelegram !== true) {
        // and what this phone still holds for it must not go out later: it would arrive as news of a
        // subscription nobody asks about
        dropQueuedFor(p.sub.id);
        void reportSubscriptionOff(phoneSourceContext(), p.sub.id);
      }
    } else {
      const first = loadSubs().length === 0;
      if (subsLimitReached()) { setLimited(true); return false; }
      saved = addSubscription(input);
      if (saved && first) void askNotifyOnce().catch(() => {});
    }
    if (!saved) { setError(t('monitor.sub.errSave')); return false; }
    reloadMonitor();
    showToast(p.sub ? t('monitor.sub.saved') : t('monitor.sub.created'));
    p.onSaved?.(saved);
    p.onClose();
    return true;
  };
  const close = () => {
    if (!dirty()) { p.onClose(); return; }
    void askSaveChoice(t('monitor.sub.saveAsk'), t('common.save'), t('monitor.sub.discard')).then((answer) => {
      if (answer === 'save') save();
      else if (answer === 'discard') p.onClose();
    });
  };

  const remove = async () => {
    if (!p.sub) return;
    if (!(await askConfirm(t('monitor.sub.deleteAsk', { query: p.sub.query }), t('common.delete'), { destructive: true, testId: 'PD47' }))) return;
    removeSubscription(p.sub.id);
    dropQueuedFor(p.sub.id);
    void reportSubscriptionOff(phoneSourceContext(), p.sub.id);
    reloadMonitor();
    showToast(t('monitor.sub.deleted'));
    p.onDeleted?.();
    p.onClose();
  };

  if (limited) return <SubsLimitSheet onClose={p.onClose} />;

  if (picking) {
    return (
      <Sheet label={t('monitor.sub.sourcesLabel')} testId="PD03" onClose={() => setPicking(false)}>
        <div class="m-sheet-title">{t('monitor.sub.sources')}</div>
        <div class="m-sheet-scroll m-sub-pick">
          <button type="button" role="radio" aria-checked={sources === null} class="m-opt" onClick={() => setSources(null)}>
            <span class="m-opt-name m-grow">{t('monitor.sub.allEnabledOption')}</span>
            {sources === null && <Icon d={CHECK} size={20} />}
          </button>
          {all.map((s) => {
            const on = sources !== null && sources.indexOf(s.id) >= 0;
            return (
              <button
                key={s.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                class="m-opt"
                onClick={() => (sources === null ? setSources([s.id]) : toggleSource(s.id))}
              >
                <span class="m-opt-name m-grow">{s.name}</span>
                {on && <Icon d={CHECK} size={20} />}
              </button>
            );
          })}
        </div>
        <button type="button" class="m-btn m-btn-primary" onClick={() => setPicking(false)}>
          {t('common.done')}
        </button>
      </Sheet>
    );
  }

  return (
    <Sheet label={t('monitor.sub.title')} testId="PD04" className="m-sub-sheet" onClose={close}>
      <div class="m-sheet-title">{t('monitor.sub.title')}</div>
      <div class="m-sheet-scroll m-sub-form">
        <div class="m-field">
          <label for="m-sub-query">{t('monitor.sub.query')}</label>
          <TextField id="m-sub-query" class="m-input" type="text" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
        </div>
        <div class="m-muted m-small">{t('monitor.sub.quality')}</div>
        <div class="m-seg m-sub-quality" role="group" aria-label={t('monitor.sub.quality')}>
          {qualityLabels().map((q) => (
            <button
              key={q.id}
              type="button"
              class={'m-seg-btn' + (quality === q.id ? ' on' : '')}
              aria-pressed={quality === q.id}
              onClick={() => setQuality(q.id)}
            >
              {q.label}
            </button>
          ))}
        </div>
        <div class="m-marks-pair">
          <div class="m-field">
            <label for="m-sub-seeds">{t('monitor.sub.seeds')}</label>
            <TextField id="m-sub-seeds" class="m-input" type="text" inputMode="numeric" placeholder={t('monitor.sub.anySeeds')} value={seeds} onInput={(e) => setSeeds((e.target as HTMLInputElement).value)} />
            <span class="m-seed-step">
              <button type="button" aria-label={t('monitor.sub.seedsLess')} onClick={() => setSeeds((v) => { const n = parseInt(v || '0', 10) || 0; return n <= 1 ? '' : String(n - 1); })}>-</button>
              <button type="button" aria-label={t('monitor.sub.seedsMore')} onClick={() => setSeeds((v) => String((parseInt(v || '0', 10) || 0) + 1))}>+</button>
            </span>
          </div>
          <div class="m-field">
            <label for="m-sub-size">{t('monitor.sub.size')}</label>
            <TextField
              id="m-sub-size"
              class="m-input"
              type="text"
              inputMode="decimal"
              placeholder={t('monitor.sub.noLimit')}
              value={size}
              onInput={(e) => setSize((e.target as HTMLInputElement).value)}
            />
          </div>
        </div>
        <button type="button" class="m-set-row m-set-pick" aria-haspopup="dialog" onClick={() => setPicking(true)}>
          <span>{t('monitor.sub.sources')}</span>
          <span class="m-muted">{sourcesLabel} ›</span>
        </button>
        <div class="m-skip-row">
          <span class="m-skip-text">
            {t('monitor.sub.notify')}
            <span class="m-muted m-small">{t('monitor.sub.notifyHint')}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={notify}
            aria-label={t('monitor.sub.notify')}
            class={'m-switch' + (notify ? ' on' : '')}
            onClick={() => setNotify(!notify)}
          >
            <span class="m-switch-knob" />
          </button>
        </div>
        <div class="m-skip-row">
          <span class="m-skip-text">
            {t('monitor.sub.telegram')}
            <span class="m-muted m-small">{t('monitor.sub.telegramHint')}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={notifyTelegram}
            aria-label={t('monitor.sub.telegram')}
            class={'m-switch' + (notifyTelegram ? ' on' : '')}
            data-sub-telegram
            onClick={() => setNotifyTelegram(!notifyTelegram)}
          >
            <span class="m-switch-knob" />
          </button>
        </div>
        <div class="m-skip-row">
          <span class="m-skip-text">
            {t('monitor.sub.better')}
            <span class="m-muted m-small">{t('monitor.sub.betterHint')}</span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={better}
            aria-label={t('monitor.sub.better')}
            class={'m-switch' + (better ? ' on' : '')}
            onClick={() => setBetter(!better)}
          >
            <span class="m-switch-knob" />
          </button>
        </div>
        {p.sub && <div class="m-muted m-small">{t('monitor.sub.silentNote')}</div>}
      </div>
      {error && (
        <div class="m-error" role="alert">
          {error}
        </div>
      )}
      <div class="m-marks-actions m-sheet-dock">
        {p.sub ? (
          <button type="button" class="m-btn m-btn-secondary m-danger-text" onClick={() => void remove()}>
            {t('common.delete')}
          </button>
        ) : (
          <button type="button" class="m-btn m-btn-secondary" onClick={p.onClose}>
            {t('common.cancel')}
          </button>
        )}
        <button type="button" class="m-btn m-btn-primary" onClick={save}>
          {t('common.save')}
        </button>
      </div>
    </Sheet>
  );
}
