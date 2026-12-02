import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api, post } from '@/lib/api';
import { askConfirm } from '@/components/confirm';
import { useLive } from '@/lib/live';
import { toast } from '@/components/chrome';
import { Modal } from '@/components/modal';
import { Stamp } from '@/components/stamp';
import { filterLogLines } from '@/lib/logText';
import { exactStamp } from '@/lib/time';
import type { DeskData } from '@/lib/desk';

type Group = {
  id: string;
  status: string;
  count: number;
  devices: number;
  versions: string[];
  firstAt: number;
  lastAt: number;
  title: string;
  regression: boolean;
  kind?: string;
  platforms?: { p: string; n: number }[];
  hourly?: { t: number; v: number }[];
};

type Occurrence = { id: string; at: number; version: string; platform: string; device: string; kind: string; full: boolean; shot: boolean };
type CrashUser = { deviceId: string; accountId: string; who: string; lastSeenAt: number };

type Detail = {
  ok: boolean;
  title: string;
  occurrences: Occurrence[];
  platforms: { p: string; n: number }[];
  versions: string[];
  devices: number;
  count: number;
  firstAt: number;
  lastAt: number;
  status: string;
  kind: string;
  comment: string;
  regression: boolean;
  draft: string;
};

const REPO = 'spacesarmat/omp';
const STATUS_LABELS: Record<string, string> = { new: 'Новый', progress: 'В работе', fixed: 'Исправлен', ignored: 'Игнор' };
const FILTER_LABELS: Record<string, string> = { all: 'Все', open: 'Неразобранное', new: 'Новые', progress: 'В работе', fixed: 'Исправлены', ignored: 'Игнор', regression: 'Регрессии' };
const FILTERS = ['open', 'all', 'new', 'progress', 'fixed', 'ignored', 'regression'];
const STATUS_ORDER = ['new', 'progress', 'fixed', 'ignored'];

/** The default view: untouched groups plus anything that came back after a fix. The chip count uses the same rule. */
function isOpen(g: Group) {
  return g.status === 'new' || g.status === 'progress' || !!g.regression;
}

/** Crash counts per hour of the last day. Own bars, not a chart: there is one row per card. */
function Trend({ rows }: { rows?: { t: number; v: number }[] }) {
  const data = rows || [];
  if (!data.length) return null;
  const max = data.reduce((m, r) => (r.v > m ? r.v : m), 1);
  return (
    <div className="flex h-6 items-end" title="сбои по часам за сутки" aria-label="сбои по часам за сутки">
      {data.map((r) => (
        <span key={r.t} className="inline-block w-1.5 rounded-sm" style={{ height: Math.max(3, Math.round((r.v / max) * 24)) + 'px', background: '#F9C400', marginLeft: '2px' }} />
      ))}
    </div>
  );
}

function platformLine(rows?: { p: string; n: number }[]) {
  return (rows || []).map((r) => r.p + ' x' + r.n).join(', ');
}

function issueUrl(title: string, body: string) {
  return 'https://github.com/' + REPO + '/issues/new?title=' + encodeURIComponent('[crash] ' + title) + '&body=' + encodeURIComponent(body);
}

/**
 * A saved log is up to 20 000 characters, and encodeURIComponent turns Cyrillic into six bytes per
 * character, so the whole journal would not survive GitHub's own URL limit. The full text stays one
 * button away, the link only carries the head.
 */
const ISSUE_LOG_CAP = 6000;

/**
 * A saved log is up to 20 000 characters, and encodeURIComponent turns Cyrillic into six bytes per
 * character, so the whole journal would not survive GitHub's own URL limit. The full text stays one
 * button away, the link only carries the head.
 *
 * Whole code points only, and no lone surrogate: a naive slice at 6000 can cut an emoji in half, and
 * encodeURIComponent throws URIError on a half pair, which would break the render of this very window.
 * A lone half can also arrive inside a saved log on its own.
 */
function issueBody(draft: string, log: string) {
  const clean = Array.from(log).filter((c) => !(c.length === 1 && c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdfff));
  const text = clean.length > ISSUE_LOG_CAP ? clean.slice(0, ISSUE_LOG_CAP).join('') + '\n... начало журнала, целиком он под кнопкой «Копировать лог»' : clean.join('');
  return draft + '\n\n' + text;
}

/** Issue text for a card before its log was ever opened. The stack itself lives in the detail window. */
function stubDraft(g: Group) {
  return 'Группа: ' + g.id + '\nРаз: ' + g.count + '\nУстройства: ' + g.devices + '\nВерсии: ' + (g.versions || []).join(', ') + '\n\nСтек и лог - в карточке сбоя в админке биллинга.';
}

export function CrashesDesk({ csrf }: { csrf: string }) {
  const { paused } = useLive();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['crashes'],
    refetchInterval: paused ? false : 15000,
    queryFn: () => api<{ groups?: Group[] }>('/admin/api/crashes'),
  });
  const all = q.data?.groups || [];
  const [text, setText] = useState('');
  const [status, setStatus] = useState('open');
  const [sort, setSort] = useState('last');
  const [open, setOpen] = useState<Group | null>(null);

  const counts: Record<string, number> = { all: all.length, open: 0, new: 0, progress: 0, fixed: 0, ignored: 0, regression: 0 };
  for (const g of all) {
    if (counts[g.status] !== undefined) counts[g.status] += 1;
    if (g.regression) counts.regression += 1;
    if (isOpen(g)) counts.open += 1;
  }

  const needle = text.trim().toLowerCase();
  const rows = all
    .filter((g) => {
      if (status === 'open' && !isOpen(g)) return false;
      if (status === 'regression' && !g.regression) return false;
      if (status !== 'all' && status !== 'open' && status !== 'regression' && g.status !== status) return false;
      if (!needle) return true;
      return ((g.title || '') + ' ' + g.id + ' ' + (g.versions || []).join(' ') + ' ' + (g.kind || '')).toLowerCase().indexOf(needle) >= 0;
    })
    .sort((a, b) => {
      if (sort === 'count') return b.count - a.count || (b.lastAt || 0) - (a.lastAt || 0);
      if (sort === 'devices') return b.devices - a.devices || (b.lastAt || 0) - (a.lastAt || 0);
      if (sort === 'first') return (a.firstAt || 0) - (b.firstAt || 0);
      return (b.lastAt || 0) - (a.lastAt || 0);
    });

  async function copyDraft(g: Group) {
    const d = await api<Detail>('/admin/api/crashes/reports?id=' + encodeURIComponent(g.id));
    void navigator.clipboard.writeText(d.draft || '').then(
      () => toast('Текст issue скопирован'),
      () => toast('Не скопировалось'),
    );
  }

  async function setStatusOf(id: string, next: string) {
    const r = await post('/admin/api/crashes/status', csrf, { id, status: next, confirm: 'yes' });
    if (r.ok === false) {
      toast('Не вышло');
      return;
    }
    void qc.invalidateQueries({ queryKey: ['crashes'] });
  }

  return (
    <div className="space-y-2">
      {all.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Сбои</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">Сбоев нет. Сюда попадают падения приложений, когда телефон их присылает.</CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {FILTERS.map((key) => (
              <Button key={key} variant={status === key ? 'default' : 'secondary'} size="sm" onClick={() => setStatus(key)}>
                {FILTER_LABELS[key]}
                <span className="font-mono text-xs opacity-70">{counts[key] || 0}</span>
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="h-10 min-w-56 flex-1 rounded-md border border-input bg-background px-3 text-sm text-foreground"
              value={text}
              aria-label="Поиск по сбоям"
              placeholder="Поиск: сообщение, id, версия, тип"
              autoComplete="off"
              onChange={(e) => setText(e.target.value)}
            />
            <select className="h-10 rounded-md border border-input bg-secondary px-2 text-sm" value={sort} aria-label="Сортировка сбоев" onChange={(e) => setSort(e.target.value)}>
              <option value="last">Сначала свежие</option>
              <option value="count">Сначала частые</option>
              <option value="devices">Сначала у многих</option>
              <option value="first">Сначала старые группы</option>
            </select>
          </div>
          {rows.length === 0 ? <p className="text-sm text-muted-foreground">Под фильтр не попал ни один сбой.</p> : null}
          {rows.map((g) => (
            <Card key={g.id}>
              <CardContent className="space-y-2 pt-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-64 flex-1">
                    <div className="font-medium">{g.title}</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {g.id} · {g.count} · устройств {g.devices} · {STATUS_LABELS[g.status] || g.status}
                      {g.regression ? ' · регрессия' : ''}
                      {g.kind ? ' · ' + g.kind : ''}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      был <Stamp ms={g.lastAt} /> · впервые <Stamp ms={g.firstAt} />
                      {(g.versions || []).length ? ' · ' + (g.versions || []).join(', ') : ''}
                      {platformLine(g.platforms) ? ' · ' + platformLine(g.platforms) : ''}
                    </div>
                  </div>
                  <Trend rows={g.hourly} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setOpen(g)}>Открыть</Button>
                  <Button variant="secondary" onClick={() => void copyDraft(g)}>
                    Текст issue
                  </Button>
                  <Button asChild variant="secondary">
                    <a href={issueUrl(g.title, stubDraft(g))} target="_blank" rel="noreferrer">
                      Issue на GitHub
                    </a>
                  </Button>
                  {STATUS_ORDER.map((s) => (
                    <Button
                      key={s}
                      variant="secondary"
                      disabled={g.status === s}
                      onClick={() => {
                        void askConfirm({ title: 'Статус сбоя', body: 'Поставить статус «' + STATUS_LABELS[s] + '»?', yes: 'Поставить' }).then((ok) => {
                          if (ok) void setStatusOf(g.id, s);
                        });
                      }}
                    >
                      {STATUS_LABELS[s]}
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </>
      )}
      {open ? <CrashDetail group={open} onClose={() => setOpen(null)} onStatus={setStatusOf} /> : null}
    </div>
  );
}

/** One crash group: the samples the server kept for it, the full text of any sample, and who hit it. */
function CrashDetail({ group, onClose, onStatus }: { group: Group; onClose: () => void; onStatus: (id: string, s: string) => Promise<void> }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [pick, setPick] = useState('');
  const [log, setLog] = useState('');
  const [filter, setFilter] = useState('');
  const [failed, setFailed] = useState(false);
  const [users, setUsers] = useState<CrashUser[] | null>(null);
  const [usersNote, setUsersNote] = useState('');
  const [showShot, setShowShot] = useState('');
  const gen = useRef(0);

  async function loadReport(reportId: string) {
    const mine = ++gen.current;
    setPick(reportId);
    setLog('');
    try {
      const res = await fetch('/admin/api/crashes/log?id=' + encodeURIComponent(group.id) + (reportId ? '&reportId=' + encodeURIComponent(reportId) : ''), { credentials: 'same-origin' });
      const text = await res.text();
      if (mine !== gen.current) return;
      setLog(text);
    } catch {
      if (mine !== gen.current) return;
      setLog('лог недоступен');
    }
  }

  function loadDetail() {
    setFailed(false);
    let alive = true;
    void api<Detail>('/admin/api/crashes/reports?id=' + encodeURIComponent(group.id)).then(
      (d) => {
        if (!alive) return;
        // api() resolves on any HTTP status, so a 503 with a JSON body lands here as a success.
        if (d.ok === false) {
          setFailed(true);
          void loadReport('');
          return;
        }
        setDetail(d);
        void loadReport(d.occurrences && d.occurrences.length ? d.occurrences[0].id : '');
      },
      () => {
        if (!alive) return;
        // Without this the window sat on "загрузка…" forever and hid a log the server could still give.
        setFailed(true);
        void loadReport('');
      },
    );
    return () => {
      alive = false;
    };
  }

  useEffect(() => loadDetail(), [group.id]);

  const shown = filterLogLines(log, filter);
  const body = issueBody(detail?.draft || stubDraft(group), shown);
  const current = detail?.status || group.status;
  const noCases = detail && !(detail.occurrences || []).length;
  const picked = (detail?.occurrences || []).find((o) => o.id === pick);

  return (
    <Modal title={group.title} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <select className="h-10 min-w-56 rounded-md border border-input bg-secondary px-2 text-sm" value={pick} aria-label="Случай сбоя" onChange={(e) => void loadReport(e.target.value)}>
          {!detail ? <option value="">загрузка…</option> : null}
          {noCases ? <option value="">последний доступный</option> : null}
          {(detail?.occurrences || []).map((o) => (
            <option key={o.id} value={o.id}>
              {exactStamp(o.at)} · {o.platform || '-'} · {o.version || '-'} · {o.device ? o.device.slice(0, 8) : '-'}
              {o.full ? '' : ' · стек группы'}
            </option>
          ))}
        </select>
        <input
          className="h-10 min-w-40 flex-1 rounded-md border border-input bg-background px-3 text-sm text-foreground"
          value={filter}
          aria-label="Фильтр строк"
          placeholder="Фильтр строк"
          autoComplete="off"
          onChange={(e) => setFilter(e.target.value)}
        />
        <Button
          variant="secondary"
          onClick={() => {
            if (!shown) {
              toast('Пусто');
              return;
            }
            void navigator.clipboard.writeText(shown).then(
              () => toast('Скопировано'),
              () => toast('Не скопировалось'),
            );
          }}
        >
          Копировать лог
        </Button>
        <Button asChild variant="secondary">
          <a href={issueUrl(group.title, body)} target="_blank" rel="noreferrer">
            Issue на GitHub
          </a>
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs text-muted-foreground">
        <span className="font-mono">{group.id}</span>
        <span>раз: {detail?.count ?? group.count}</span>
        <span>устройств: {detail?.devices ?? group.devices}</span>
        <span>статус: {STATUS_LABELS[current] || current}</span>
        {detail?.kind ? <span>тип: {detail.kind}</span> : null}
        {detail?.regression ? <span>регрессия</span> : null}
        <span>
          впервые: {detail?.firstAt ? exactStamp(detail.firstAt) : '-'} · был: {detail?.lastAt ? exactStamp(detail.lastAt) : '-'}
        </span>
        {platformLine(detail?.platforms) ? <span>{platformLine(detail?.platforms)}</span> : null}
        {(detail?.versions || []).length ? <span className="font-mono">{(detail?.versions || []).join(', ')}</span> : null}
        <Trend rows={group.hourly} />
        {STATUS_ORDER.map((s) => (
          <Button
            key={s}
            variant="secondary"
            size="sm"
            disabled={current === s}
            onClick={() => {
              void askConfirm({ title: 'Статус сбоя', body: 'Поставить статус «' + STATUS_LABELS[s] + '»?', yes: 'Поставить' }).then(async (ok) => {
                if (!ok) return;
                await onStatus(group.id, s);
                setDetail(await api<Detail>('/admin/api/crashes/reports?id=' + encodeURIComponent(group.id)));
              });
            }}
          >
            {STATUS_LABELS[s]}
          </Button>
        ))}
      </div>
      {detail?.comment ? <p className="border-b border-border px-4 py-2 text-sm">{detail.comment}</p> : null}
      {failed ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-secondary/40 px-4 py-2 text-sm">
          <span>Не удалось загрузить случаи группы.</span>
          <Button variant="secondary" size="sm" onClick={loadDetail}>
            Повторить
          </Button>
        </div>
      ) : null}
      {picked?.shot ? (
        <div className="shrink-0 border-b border-border px-4 py-2">
          {showShot === picked.id ? (
            <img
              src={'/admin/api/crashes/shot?id=' + encodeURIComponent(group.id) + '&reportId=' + encodeURIComponent(picked.id)}
              alt="Снимок экрана сбоя"
              className="max-h-48 w-auto max-w-full rounded-md border border-border object-contain"
            />
          ) : (
            // Device pixels load only on demand: opening a text triage dialog must not push an image
            // through the browser decoder by itself.
            <Button variant="secondary" size="sm" onClick={() => setShowShot(picked.id)}>
              Показать снимок экрана
            </Button>
          )}
        </div>
      ) : null}
      <pre className="min-h-40 flex-1 overflow-auto whitespace-pre-wrap break-words bg-background p-4 font-mono text-xs">{shown || (filter.trim() ? 'Нет строк' : 'загрузка…')}</pre>
      <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            void api<{ users?: CrashUser[]; available?: boolean; error?: string }>('/admin/api/crashes/users?id=' + encodeURIComponent(group.id)).then((r) => {
              if (r.available === false) {
                setUsers([]);
                setUsersNote(r.error || 'Реестр устройств недоступен');
                return;
              }
              setUsersNote('');
              setUsers(r.users || []);
            })
          }
        >
          Кому случилось
        </Button>
        {users ? <span className="text-xs text-muted-foreground">{usersNote || (users.length ? users.length + ' аккаунтов' : 'Ни один девайс не привязан к аккаунту')}</span> : null}
      </div>
      {users && users.length ? (
        <div className="max-h-32 overflow-auto px-4 pb-3">
          {users.map((u) => (
            <div key={u.deviceId} className="flex items-center justify-between gap-2 font-mono text-xs">
              <span>
                {u.deviceId} · {u.who || 'без имени'}
              </span>
              {u.accountId ? (
                <a className="underline" href={'/admin/?id=' + encodeURIComponent(u.accountId)}>
                  аккаунт
                </a>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </Modal>
  );
}

export function BroadcastDesk({ csrf }: { csrf: string }) {
  const [text, setText] = useState('');
  const [segment, setSegment] = useState('all');
  const [preview, setPreview] = useState<{ id: string; count: number } | null>(null);
  const previewGen = useRef(0);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Рассылка в бот</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <textarea
          className="min-h-28 w-full rounded-md border border-border bg-background p-2 text-sm"
          value={text}
          onChange={(e) => {
            previewGen.current += 1;
            setPreview(null);
            setText(e.target.value);
          }}
          placeholder="Текст сообщения"
        />
        <select
          className="h-10 rounded-md border border-border bg-secondary px-2"
          value={segment}
          onChange={(e) => {
            previewGen.current += 1;
            setPreview(null);
            setSegment(e.target.value);
          }}
          aria-label="Кому"
        >
          <option value="all">Все с Telegram</option>
          <option value="active">Активная подписка</option>
          <option value="lapsed">Без активной подписки</option>
        </select>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              const gen = ++previewGen.current;
              void post('/admin/api/broadcast/preview', csrf, { text, segment }).then((r) => {
                if (gen !== previewGen.current) return;
                const extra = r as { id?: string; count?: number; ok?: boolean };
                if (!extra.ok || !extra.id) {
                  toast('Не удалось');
                  return;
                }
                setPreview({ id: extra.id, count: extra.count || 0 });
                toast('Получателей: ' + (extra.count || 0));
              });
            }}
          >
            Предпросмотр
          </Button>
          <Button
            disabled={!preview}
            onClick={() => {
              if (!preview) return;
              void askConfirm({
                title: 'Рассылка',
                body: 'Отправить ' + preview.count + ' сообщений? Это нельзя отменить.',
                yes: 'Отправить',
              }).then((ok) => {
                if (!ok || !preview) return;
              void post('/admin/api/broadcast/send', csrf, { id: preview.id, confirm: 'yes' }).then((r) => {
                toast(r.ok ? 'Отправлено' : 'Не отправлено');
                setPreview(null);
              });
              });
            }}
          >
            Отправить
          </Button>
        </div>
        {preview ? <p className="text-sm text-muted-foreground">Черновик на {preview.count}. Само по себе ничего не уходит.</p> : null}
      </CardContent>
    </Card>
  );
}

export function VersionsDesk({ data }: { data?: DeskData }) {
  const rows = data?.versions || [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Версии приложений</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        <p className="text-muted-foreground">Бета сейчас: {data?.betaPercent ?? 100}% устройств, которые сами включили бету.</p>
        {rows.length === 0 ? <p>Пока нет сигналов версии.</p> : null}
        {rows.map((r) => (
          <div key={r.label} className="flex justify-between font-mono">
            <span>{r.label}</span>
            <span>{r.count}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function LoginsDesk() {
  const q = useQuery({ queryKey: ['logins'], queryFn: () => api<{ rows?: { at: number; ip: string; ua: string; result: string; telegramId?: string }[] }>('/admin/api/logins') });
  const rows = q.data?.rows || [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Входы в админку</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        {rows.length === 0 ? <p className="text-muted-foreground">Записей нет</p> : null}
        {rows.map((r, i) => (
          <div key={i} className="font-mono text-xs">
            <Stamp ms={r.at} /> {r.result} {r.ip || '-'} {r.telegramId || ''} {r.ua || ''}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

