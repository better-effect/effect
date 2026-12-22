import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  AUTHOR_STATES,
  BLOCKED_REASON,
  candidates,
  exclusion,
  repairRank,
  claimRef,
  DECISION_LABEL,
  DEFAULT_LEASE_MS,
  DEFAULT_LIMIT,
  isModelDecision,
  OWN_HINT,
  STALE_HINT,
} from './model.ts';
import { vendorOf } from './vendors.ts';
import type { Board, Candidate, Comment, Details, Pick, PickTrace, Worker } from './model.ts';
import { lateRound, verdictsOfStage } from './verdicts.ts';

const ROUND_PATTERN: Readonly<RegExp> = Object.freeze(/^ROUND: (\d+)/mu);
const WORD_PATTERN: Readonly<RegExp> = Object.freeze(
  /^(PLAN READY|RED READY|GREEN READY|MERGE WITHDRAWN|CLAIM|RELEASED)\b/u,
);
const VERDICT_PREFIX = 'VERDICT:';
const VERDICT_STATES: readonly string[] = Object.freeze([
  'plan-review',
  'red-review',
  'code-review',
]);

interface Marker {
  readonly word: string;
  readonly createdAt: string;
  readonly editedAt: string;
  readonly fields: ReadonlyMap<string, string>;
  readonly round: number | undefined;
}

interface Read {
  readonly markers: readonly Marker[];
  readonly claim: string;
}

const AUTHOR_MARKERS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['plan-review', ['PLAN READY', 'planner']],
  ['red-review', ['RED READY', 'worker']],
  ['code-review', ['GREEN READY', 'worker']],
  ['merge', ['GREEN READY', 'worker']],
]);

const LEASE_CAP_FACTOR = 2;

function validTime(time: string | undefined): time is string {
  return time !== undefined && !Number.isNaN(Date.parse(time));
}

function editedAtOf(comment: Comment): string {
  return validTime(comment.updatedAt) ? comment.updatedAt : comment.createdAt;
}

function wordOf(firstLine: string): string {
  return firstLine.startsWith(VERDICT_PREFIX)
    ? 'VERDICT'
    : (WORD_PATTERN.exec(firstLine)?.[1] ?? '');
}

function fieldsOfLine(text: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const found of text.matchAll(/(\w[\w-]*)=(\S+)/gu)) {
    fields.set(found[1] ?? '', found[2] ?? '');
  }
  return fields;
}

function markerOf(comment: Comment): Marker {
  const base = { createdAt: comment.createdAt, editedAt: editedAtOf(comment) };
  if (!comment.trusted) return { ...base, word: '', fields: new Map(), round: undefined };
  const firstLine = comment.body.split('\n', 1)[0] ?? '';
  const round = ROUND_PATTERN.exec(comment.body)?.[1];
  const word = wordOf(firstLine);
  const head = word === 'VERDICT' ? comment.body.split('\n', 3).join('\n') : firstLine;
  return {
    ...base,
    word,
    fields: fieldsOfLine(head),
    round: round === undefined ? undefined : Number(round),
  };
}

function newest(markers: readonly Marker[], word: string, state?: string): Marker | undefined {
  let last: Marker | undefined;
  for (const marker of markers) {
    if (marker.word !== word) continue;
    if (state !== undefined && marker.fields.get('stage') !== state) continue;
    if (last === undefined || marker.createdAt >= last.createdAt) last = marker;
  }
  return last;
}

function sameWorker(id: string | undefined, worker: Worker): boolean {
  return id !== undefined && (id === worker.id || id.endsWith(`/${worker.id}`));
}

function isLive(
  claim: Marker,
  released: Marker | undefined,
  now: number,
  worker: Worker | undefined,
): boolean {
  const lease = Date.parse(claim.fields.get('lease-until') ?? '');
  const cap = Date.parse(claim.editedAt) + LEASE_CAP_FACTOR * (worker?.leaseMs ?? DEFAULT_LEASE_MS);
  return (
    (released === undefined || claim.createdAt > released.createdAt) && Math.min(lease, cap) > now
  );
}

function claimState(
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker | undefined,
): string {
  const ref = claimRef(candidate.state, candidate.issue.number);
  const hasRef = board.claimRefs.has(ref);
  const claim = newest(markers, 'CLAIM', candidate.state);
  const released = newest(markers, 'RELEASED', candidate.state);
  if (claim === undefined || !isLive(claim, released, board.now, worker)) {
    return hasRef ? 'stale' : 'free';
  }
  return worker && sameWorker(claim.fields.get('worker'), worker) ? 'mine' : 'live';
}

function reviewedBefore(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  const verdicts = verdictsOfStage(markers, candidate.state);
  return (
    lateRound(verdicts.length) && verdicts.some((verdict) => sameWorker(verdict.reviewer, worker))
  );
}

function claimIsNewest(candidate: Candidate, markers: readonly Marker[]): boolean {
  const claim = newest(markers, 'CLAIM', candidate.state);
  const released = newest(markers, 'RELEASED', candidate.state);
  return claim !== undefined && (released === undefined || claim.createdAt > released.createdAt);
}

function vendorReason(
  model: string | undefined,
  worker: Worker,
  waived: boolean,
): string | undefined {
  const shared =
    !waived && model !== undefined && vendorOf(model, worker.vendorRules ?? []) === worker.vendor;
  return shared ? 'Author and reviewer share a vendor' : undefined;
}

function reviewReason(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker,
): string | undefined {
  const author = AUTHOR_MARKERS.get(candidate.state);
  if (author === undefined) return undefined;
  const ready = newest(markers, author[0]);
  if (sameWorker(ready?.fields.get(author[1]), worker)) return 'Worker authored this change';
  const waived = worker.sameVendorAllowed === true && VERDICT_STATES.includes(candidate.state);
  return (
    vendorReason(ready?.fields.get('model'), worker, waived) ??
    (reviewedBefore(candidate, markers, worker) ? 'Repeat reviewer in a late round' : undefined)
  );
}

function reviewDone(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker | undefined,
): boolean {
  if (!VERDICT_STATES.includes(candidate.state)) return false;
  const author = AUTHOR_MARKERS.get(candidate.state);
  const ready = author === undefined ? undefined : newest(markers, author[0]);
  const verdict = newest(markers, 'VERDICT');
  if (ready === undefined || verdict === undefined || verdict.createdAt <= ready.createdAt) {
    return false;
  }
  if (verdict.fields.get('independence') === 'waived' && worker?.sameVendorAllowed !== true) {
    return false;
  }
  const withdrawn = newest(markers, 'MERGE WITHDRAWN');
  return withdrawn === undefined || withdrawn.createdAt <= verdict.createdAt;
}

function testsRefused(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  return (
    candidate.state === 'green' &&
    sameWorker(newest(markers, 'RED READY')?.fields.get('worker'), worker)
  );
}

function conflictFirst(
  listed: readonly Candidate[],
  details: Details,
  trace?: PickTrace,
): Op<readonly Candidate[]> {
  return op('conflict-first')(async (ctx) => {
    const conflicted = details.conflicted;

    const first: Candidate[] = [];
    for (const candidate of listed) {
      if (candidate.pull === undefined || candidate.pull.draft) continue;
      const known = candidate.pull.signals?.conflict;
      if (
        known === true ||
        (known === undefined &&
          conflicted !== undefined &&
          (await ctx.use(conflicted(candidate.pull))))
      ) {
        first.push(candidate);
        trace?.conflict(candidate.issue.number);
      }
    }
    const firstSet = new Set(first);
    return [...first, ...listed.filter((candidate) => !firstSet.has(candidate))].toSorted(
      (a, b) => repairRank(a) - repairRank(b),
    );
  });
}

function blockedFor(candidate: Candidate, details: Details): Op<string | undefined> {
  return op('blocked-for')(async (ctx) => {
    if (candidate.issue.blockedBy === 0) return undefined;
    const found = await ctx.use(details.blockers(candidate.issue.number));
    if (found.length === 0) return 'Dependency details unavailable';
    const open = found.filter((blocker) => blocker.open && !isModelDecision(blocker));
    if (!AUTHOR_STATES.includes(candidate.state))
      return open.length > 0 ? 'Open dependencies prevent review or decision' : undefined;
    return open.some((blocker) => !blocker.labels.includes(DECISION_LABEL))
      ? 'Open dependency other than a decision'
      : undefined;
  });
}

function newestClaimOrRelease(markers: readonly Marker[]): Marker | undefined {
  const claim = newest(markers, 'CLAIM');
  const released = newest(markers, 'RELEASED');
  if (claim === undefined) return released;
  return released !== undefined && released.createdAt >= claim.createdAt ? released : claim;
}

function waitsForDecision(
  candidate: Candidate,
  markers: readonly Marker[],
  details: Details,
): Op<boolean> {
  return op('waits-for-decision')(async (ctx) => {
    if (!AUTHOR_STATES.includes(candidate.state) || candidate.issue.blockedBy === 0) return false;
    const last = newestClaimOrRelease(markers);
    if (last?.word !== 'RELEASED' || last.fields.get('reason') !== BLOCKED_REASON) return false;
    const found = await ctx.use(details.blockers(candidate.issue.number));
    return found.some(
      (blocker) =>
        blocker.open && blocker.labels.includes(DECISION_LABEL) && !isModelDecision(blocker),
    );
  });
}

function pullReady(candidate: Candidate, details: Details): Op<boolean> {
  return op('pull-ready')(async (ctx) => {
    if (candidate.state !== 'code-review' && candidate.state !== 'merge') return true;
    const pull = candidate.pull;
    return (
      pull !== undefined &&
      !pull.draft &&
      pull.signals?.running !== true &&
      (await ctx.use(details.checksDone(pull.headSha)))
    );
  });
}

function markersAndClaim(
  candidate: Candidate,
  board: Board,
  worker: Worker | undefined,
  details: Details,
): Op<Read> {
  return op('markers-and-claim')(async (ctx) => {
    const read = async (fresh: boolean): Promise<readonly Marker[]> =>
      (await ctx.use(details.comments(candidate.issue.number, candidate.pull?.number, fresh)))
        .map(markerOf)
        .filter((marker) => marker.word !== '');
    const cached = await read(false);
    const claim = claimState(candidate, cached, board, worker);
    if (claim !== 'stale' || !claimIsNewest(candidate, cached)) return { markers: cached, claim };
    const markers = await read(true);
    return { markers, claim: claimState(candidate, markers, board, worker) };
  });
}

function pickFrom(candidate: Candidate, hint: string): Pick {
  return {
    number: candidate.issue.number,
    state: candidate.state,
    priority: candidate.priority,
    pull: candidate.pull?.number,
    title: candidate.issue.title,
    hint,
  };
}

function markerReason(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker | undefined,
): string | undefined {
  const reason = worker ? reviewReason(candidate, markers, worker) : undefined;
  if (reason !== undefined) return reason;
  if (worker && testsRefused(candidate, markers, worker)) return 'Worker wrote the failing tests';
  if (reviewDone(candidate, markers, worker))
    return 'Verdict already recorded after the latest handoff';
  return undefined;
}
export interface PickPool {
  readonly workers: readonly Worker[];
  readonly matched: (issue: number, workers: readonly string[]) => void;
}
function workerReason(
  candidate: Candidate,
  markers: readonly Marker[],
  worker: Worker | undefined,
  pool: PickPool | undefined,
): string | undefined {
  if (worker || !pool || pool.workers.length === 0) return markerReason(candidate, markers, worker);
  const reasons = new Set<string>();
  const eligible: string[] = [];
  for (const slot of pool.workers) {
    const why =
      exclusion(candidate.issue, candidate.state, slot) ?? markerReason(candidate, markers, slot);
    if (why !== undefined) reasons.add(why);
    else eligible.push(slot.id);
  }
  if (eligible.length === 0) return [...reasons].join(' · ');
  pool.matched(candidate.issue.number, eligible);
  return undefined;
}
function readinessReason(candidate: Candidate): string {
  if (!candidate.pull) return 'Review requires an open PR';
  return candidate.pull.draft ? 'PR is a draft' : 'PR checks still running';
}
function pickOf(
  candidate: Candidate,
  board: Board,
  worker: Worker | undefined,
  details: Details,
  trace?: PickTrace,
  pool?: PickPool,
): Op<Pick | undefined> {
  return op('pick-of')(async (ctx) => {
    const skip = (reason: string): Pick | undefined => {
      trace?.skip(candidate.issue.number, reason);
      return undefined;
    };
    const blocked = await ctx.use(blockedFor(candidate, details));
    if (blocked !== undefined) return skip(blocked);
    const { markers, claim } = await ctx.use(markersAndClaim(candidate, board, worker, details));
    if (claim === 'live') return skip('Another worker holds the claim');
    if (claim === 'mine') return pickFrom(candidate, OWN_HINT);
    if (await ctx.use(waitsForDecision(candidate, markers, details)))
      return skip('Released pending an open decision');
    const reason = workerReason(candidate, markers, worker, pool);
    if (reason !== undefined) return skip(reason);
    if (!(await ctx.use(pullReady(candidate, details)))) return skip(readinessReason(candidate));
    return pickFrom(candidate, claim === 'stale' ? STALE_HINT : '');
  });
}

export function choose(
  board: Board,
  worker: Worker | undefined,
  details: Details,
  limit: number = DEFAULT_LIMIT,
  trace?: PickTrace,
  pool?: PickPool,
): Op<readonly Pick[]> {
  return op('choose')(async (ctx) => {
    const listed = await ctx.use(conflictFirst(candidates(board, worker, trace), details, trace));
    trace?.ranked?.(listed);
    const found = new Map<number, Pick | undefined>();
    const pickFor = async (candidate: Candidate): Promise<Pick | undefined> => {
      if (!found.has(candidate.issue.number)) {
        found.set(
          candidate.issue.number,
          await ctx.use(pickOf(candidate, board, worker, details, trace, pool)),
        );
      }
      return found.get(candidate.issue.number);
    };
    const claimed = listed.filter((candidate) =>
      board.claimRefs.has(claimRef(candidate.state, candidate.issue.number)),
    );
    const own: (Pick | undefined)[] = [];
    for (const candidate of claimed) own.push(await pickFor(candidate));
    const picks: Pick[] = own
      .filter((pick) => pick?.hint === OWN_HINT)
      .filter((pick) => pick !== undefined);
    const taken = new Set(picks.map((pick) => pick.number));
    for (const candidate of listed) {
      if (picks.length >= limit) break;
      if (taken.has(candidate.issue.number)) continue;
      const pick = await pickFor(candidate);
      if (pick !== undefined) picks.push(pick);
    }
    const mine = picks.filter((pick) => pick.hint === OWN_HINT);
    const others = picks.filter((pick) => pick.hint !== OWN_HINT);
    return [...mine, ...others].slice(0, limit);
  });
}
