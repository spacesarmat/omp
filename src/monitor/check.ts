// Checking subscriptions: the unified search over the subscription's sources, its filters, then the results not seen
// before. A «Только лучшее качество» subscription reports only the best new result above the best rank it reported
// before. The first check of a subscription (and the first answer of each source) only remembers what is there.
// Chromium 53 safe.
import { searchAll, SOURCE_TIMEOUT_MS, type SearchAllOptions, type SearchHandle } from '../sources/search';
import type { Source, SourceContext, SourceResult } from '../sources/types';
import { filterForSubscription, isSeen, resultKeys, seenEntry, seenIndex } from './match';
import { qualityRank } from './quality';
import { forgetBestRelease, rememberBestRelease } from './bestRelease';
import { addFindings, bestRank, findingsOf, getSubscription, hasBestRank, loadSubs, rememberBestRank, rememberSeen, sameSearch, seenKeys, seenSources } from './subs';
import { flushReports, holdReport } from './subsReport';
import type { Finding, Subscription } from './types';

/** searchAll or a test double. */
export type SearchFn = (query: string, opts: SearchAllOptions) => SearchHandle;

export interface CheckOptions {
  /** Default: searchAll. */
  search?: SearchFn;
  /** Candidate sources for the search (default: allSources()). */
  from?: Source[];
  /** Per-source timeout, ms (default: SOURCE_TIMEOUT_MS). */
  timeoutMs?: number;
  /**
   * Per-source timeout of the sites whose Cloudflare pass is on. Subscriptions default to timeoutMs (background runs
   * have a deadline); the library checks default to CLOUDFLARE_TIMEOUT_MS (the replace sheet waits for the check).
   * The background page passes SOURCE_TIMEOUT_MS.
   */
  cloudflareTimeoutMs?: number;
  /** Unix ms of the findings (default: now). */
  now?: number;
}

export interface CheckAllOptions extends CheckOptions {
  /** Default: the saved subscriptions. */
  subs?: Subscription[];
  /** Subscriptions searched at the same time (default 2: the sites are not flooded). */
  concurrency?: number;
}

export interface SubCheckResult {
  sub: Subscription;
  /** New results (saved to the findings), best first as merged by the search. */
  findings: Finding[];
  /** The first check of the subscription: what was found only became «seen». */
  first: boolean;
  /** Source ids that answered / failed. No answer at all leaves the seen keys untouched. */
  answered: string[];
  failed: string[];
  /**
   * Findings this run reported that are not in the store (a refused write is swallowed by saveJson, or the list
   * cap pushed the newest out). Their keys stay unseen, so the next check reports them again, and nothing is
   * announced over Telegram for them. Empty or missing: everything landed.
   */
  lost?: Finding[];
}

export interface CheckResult {
  /** Every new finding, subscription by subscription. */
  findings: Finding[];
  subs: SubCheckResult[];
  /** When the check ran, unix ms. */
  at: number;
}

interface SearchOutcome {
  results: SourceResult[];
  answered: string[];
  failed: string[];
}

function runSearch(query: string, ctx: SourceContext, sources: string[] | undefined, opts: CheckOptions): Promise<SearchOutcome> {
  const search = opts.search || searchAll;
  let h: SearchHandle;
  try {
    // background runs keep the normal per-source timeout for Cloudflare sites too (the run has a deadline); a hidden
    // check still finishes natively and its cookies serve the next run
    h = search(query, { ctx, sources, from: opts.from, timeoutMs: opts.timeoutMs, cloudflareTimeoutMs: opts.cloudflareTimeoutMs || opts.timeoutMs || SOURCE_TIMEOUT_MS });
  } catch (e) {
    return Promise.resolve({ results: [], answered: [], failed: [] });
  }
  return h.done.then(
    () => ({ results: h.results(), answered: h.answered(), failed: h.failed() }),
    () => ({ results: [], answered: [], failed: h.failed() }),
  );
}

/** The source ids of a merged result (the kept one and its duplicates). */
function sourcesOf(r: SourceResult): string[] {
  return [r.source].concat(r.sources || []);
}

/** The highest quality rank among `list` (-1 for an empty one). */
function topRank(list: SourceResult[]): number {
  let max = -1;
  list.forEach((r) => {
    const rank = qualityRank(r.Title);
    if (rank > max) max = rank;
  });
  return max;
}

/**
 * «Только лучшее качество»: the one best new result (rank, then seeds) above the floor, which is the highest rank among
 * the stored best rank and every result seen before (a better release already listed is not news). Without a stored
 * rank (-1 is a rank: nothing was listed yet) (the flag was just switched on) nothing is reported: the caller stores the current best rank.
 */
function bestOnly(subId: string, fresh: SourceResult[], known: SourceResult[]): SourceResult[] {
  if (!hasBestRank(subId)) return [];
  const stored = bestRank(subId);
  const floor = Math.max(stored, topRank(known));
  let pick: SourceResult | null = null;
  let pickRank = -1;
  for (let i = 0; i < fresh.length; i++) {
    const r = fresh[i];
    const rank = qualityRank(r.Title);
    if (rank <= floor) continue;
    if (!pick || rank > pickRank || (rank === pickRank && (r.Seed || 0) > (pick.Seed || 0))) {
      pick = r;
      pickRank = rank;
    }
  }
  return pick ? [pick] : [];
}

/** The strongest listed release, even when it is not above the notification floor. */
function bestListed(list: SourceResult[]): SourceResult | null {
  let pick: SourceResult | null = null;
  let rank = -1;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const q = qualityRank(r.Title);
    if (!pick || q > rank || (q === rank && (r.Seed || 0) > (pick.Seed || 0))) {
      pick = r;
      rank = q;
    }
  }
  return pick;
}

/**
 * Checks one subscription (see the file comment); never rejects. A source answering for the first time is silent too:
 * a result only it lists is remembered, not reported.
 */
export function checkSubscription(ctx: SourceContext, sub: Subscription, opts?: CheckOptions): Promise<SubCheckResult> {
  const o = opts || {};
  // a check that reaches the server also delivers what an earlier offline cycle could not: those finds are
  // already marked seen on the phone, so nothing else would ever offer them again. Here rather than in
  // checkSubscriptions, because the phone checks one subscription at a time (the page, «Проверить сейчас», RPC),
  // and flushReports itself lets only one run be in flight
  void flushReports(ctx);
  return runSearch(sub.query, ctx, sub.sources || undefined, o).then((out) => {
    const seen = seenKeys(sub.id);
    const base: SubCheckResult = { sub, findings: [], first: seen === null, answered: out.answered, failed: out.failed };
    if (!out.answered.length) return base;
    // deleted or edited while the search ran: its findings and seen results would be orphans (or stale)
    if (!sameSearch(sub, getSubscription(sub.id))) return base;
    const matched = filterForSubscription(sub, out.results);
    const lostEntry: { [e: string]: true } = {};
    if (seen !== null) {
      const known = seenSources(sub.id);
      const index = seenIndex(seen);
      const at = o.now === undefined ? Date.now() : o.now;
      const isNew = (r: SourceResult) => !isSeen(r, index) && sourcesOf(r).some((id) => known.indexOf(id) >= 0);
      let fresh = matched.filter(isNew);
      // everything the run considered new, before «Только лучшее качество» left one pick out of it
      const candidates = fresh;
      if (sub.better) fresh = bestOnly(sub.id, fresh, matched.filter((r) => !isNew(r)));
      base.findings = fresh.map((r) => ({ subId: sub.id, key: resultKeys(r)[0], result: r, at }));
      const wrote = addFindings(base.findings);
      // addFindings says whether storage took the write; when it did not, nothing of this run is visible. When it
      // did, the stamp of the run still catches the case where the FOUND_MAX cap pushed a finding out. A finding
      // that is not in the store stays unseen, so the next check finds it again
      const kept = wrote ? findingsOf(sub.id) : [];
      base.lost = base.findings.filter((f) => !kept.some((x) => x.key === f.key && x.at === f.at));
      base.lost.forEach((f) => {
        lostEntry[seenEntry(f.result)] = true;
      });
      // a lost pick has to stay retryable, and the floor of «Только лучшее качество» is the best rank among the
      // results seen before too: so the alternatives it dropped (same or better quality) stay unseen with it,
      // otherwise one of them becomes the floor and hides the lost release for good
      if (base.lost.length) {
        let lostRank = -1;
        base.lost.forEach((f) => {
          const q = qualityRank(f.result.Title);
          if (q > lostRank) lostRank = q;
        });
        const picked = base.findings.map((f) => f.result);
        candidates.forEach((r) => {
          if (picked.indexOf(r) >= 0) return;
          if (qualityRank(r.Title) >= lostRank) lostEntry[seenEntry(r)] = true;
        });
      }
      const saved = base.findings.filter((f) => !lostEntry[seenEntry(f.result)]);
      // billing announces the stored ones in Telegram: one dropped release must not silence the whole batch,
      // because the rest are already seen and would never be offered again
      if (sub.notifyTelegram === true && saved.length && !holdReport(ctx, sub, saved)) {
        // the queue itself did not fit into storage (a full phone) and the wire has not answered yet: should it
        // fail too, these releases would never be announced, so they stay unseen and the next check tries again
        saved.forEach((f) => {
          lostEntry[seenEntry(f.result)] = true;
        });
      }
    }
    rememberSeen(sub.id, matched.map(seenEntry).filter((e) => !lostEntry[e]), out.answered);
    // the first check (and the first one after the flag was switched on) stores the best rank listed now, silently.
    // A release that did not reach the store does not raise the bar: bestOnly would hide it for good
    if (sub.better) {
      // While a finding did not reach the store, the quality floor keeps its old value: the retry the message
      // promised has to stay eligible. A sibling of the same rank that was stored (and is now seen) would
      // otherwise raise the floor and hide the lost release for good.
      if (!base.lost || !base.lost.length) rememberBestRank(sub.id, topRank(matched));
      const best = bestListed(matched);
      if (best) rememberBestRelease(sub.id, best);
      else forgetBestRelease(sub.id);
    }
    return base;
  });
}

/** Checks the subscriptions (default: all saved), a few at a time; never rejects. */
export function checkSubscriptions(ctx: SourceContext, opts?: CheckAllOptions): Promise<CheckResult> {
  const o = opts || {};
  const subs = o.subs || loadSubs();
  const at = o.now === undefined ? Date.now() : o.now;
  const results: SubCheckResult[] = [];
  const limit = Math.max(1, o.concurrency || 2);
  let next = 0;
  const worker = (): Promise<void> => {
    if (next >= subs.length) return Promise.resolve();
    const i = next++;
    return checkSubscription(ctx, subs[i], { ...o, now: at }).then((r) => {
      results[i] = r;
      return worker();
    });
  };
  const workers: Promise<void>[] = [];
  for (let w = 0; w < Math.min(limit, subs.length); w++) workers.push(worker());
  return Promise.all(workers).then(() => ({
    findings: results.reduce((acc: Finding[], r) => acc.concat(r.findings), []),
    subs: results,
    at,
  }));
}
