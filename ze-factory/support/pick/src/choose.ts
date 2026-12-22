import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  AUTHOR_STATES,
  BLOCKED_REASON,
  candidates,
  claimRef,
  DECISION_LABEL,
  DEFAULT_LEASE_MS,
  DEFAULT_LIMIT,
  isModelDecision,
  OWN_HINT,
  STALE_HINT,
} from './model.ts';
import { vendorOf } from './vendors.ts';
import type { Board, Candidate, Comment, Details, HeldLimits, Pick, Worker } from './model.ts';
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

function isLive(claim: Marker, released: Marker | undefined, now: number, worker: Worker): boolean {
  const lease = Date.parse(claim.fields.get('lease-until') ?? '');
  const cap = Date.parse(claim.editedAt) + LEASE_CAP_FACTOR * (worker.leaseMs ?? DEFAULT_LEASE_MS);
  return (
    (released === undefined || claim.createdAt > released.createdAt) && Math.min(lease, cap) > now
  );
}

function claimState(
  candidate: Candidate,
  markers: readonly Marker[],
  board: Board,
  worker: Worker,
): string {
  const ref = claimRef(candidate.state, candidate.issue.number);
  const hasRef = board.claimRefs.has(ref);
  const claim = newest(markers, 'CLAIM', candidate.state);
  const released = newest(markers, 'RELEASED', candidate.state);
  if (claim === undefined || !isLive(claim, released, board.now, worker)) {
    return hasRef ? 'stale' : 'free';
  }
  return sameWorker(claim.fields.get('worker'), worker) ? 'mine' : 'live';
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

function reviewRefused(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  const author = AUTHOR_MARKERS.get(candidate.state);
  if (author === undefined) return false;
  const ready = newest(markers, author[0]);
  const model = ready?.fields.get('model');
  const waived = worker.sameVendorAllowed === true && VERDICT_STATES.includes(candidate.state);
  return (
    sameWorker(ready?.fields.get(author[1]), worker) ||
    (!waived &&
      model !== undefined &&
      vendorOf(model, worker.vendorRules ?? []) === worker.vendor) ||
    reviewedBefore(candidate, markers, worker)
  );
}

function reviewDone(candidate: Candidate, markers: readonly Marker[], worker: Worker): boolean {
  if (!VERDICT_STATES.includes(candidate.state)) return false;
  const author = AUTHOR_MARKERS.get(candidate.state);
  const ready = author === undefined ? undefined : newest(markers, author[0]);
  const verdict = newest(markers, 'VERDICT');
  if (ready === undefined || verdict === undefined || verdict.createdAt <= ready.createdAt) {
    return false;
  }
  if (verdict.fields.get('independence') === 'waived' && worker.sameVendorAllowed !== true) {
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

function conflictFirst(listed: readonly Candidate[], details: Details): Op<readonly Candidate[]> {
  return op('conflict-first')(async (ctx) => {
    const conflicted = details.conflicted;
    if (conflicted === undefined) return listed;
    const first: Candidate[] = [];
    for (const candidate of listed) {
      if (candidate.pull === undefined || candidate.pull.draft) continue;
      if (await ctx.use(conflicted(candidate.pull))) first.push(candidate);
    }
    const firstSet = new Set(first);
    return [...first, ...listed.filter((candidate) => !firstSet.has(candidate))];
  });
}

function blockedFor(candidate: Candidate, details: Details): Op<boolean> {
  return op('blocked-for')(async (ctx) => {
    if (candidate.issue.blockedBy === 0) return false;
    const found = await ctx.use(details.blockers(candidate.issue.number));
    if (found.length === 0) return true;
    const open = found.filter((blocker) => blocker.open && !isModelDecision(blocker));
    return AUTHOR_STATES.includes(candidate.state)
      ? open.some((blocker) => !blocker.labels.includes(DECISION_LABEL))
      : open.length > 0;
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
    return pull !== undefined && !pull.draft && (await ctx.use(details.checksDone(pull.headSha)));
  });
}

function markersAndClaim(
  candidate: Candidate,
  board: Board,
  worker: Worker,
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

function pickOf(
  candidate: Candidate,
  board: Board,
  worker: Worker,
  details: Details,
): Op<Pick | undefined> {
  return op('pick-of')(async (ctx) => {
    if (await ctx.use(blockedFor(candidate, details))) return undefined;
    const { markers, claim } = await ctx.use(markersAndClaim(candidate, board, worker, details));
    if (claim === 'live') return undefined;
    if (claim === 'mine') return pickFrom(candidate, OWN_HINT);
    if (await ctx.use(waitsForDecision(candidate, markers, details))) return undefined;
    if (
      reviewRefused(candidate, markers, worker) ||
      testsRefused(candidate, markers, worker) ||
      reviewDone(candidate, markers, worker)
    ) {
      return undefined;
    }
    if (!(await ctx.use(pullReady(candidate, details)))) return undefined;
    return pickFrom(candidate, claim === 'stale' ? STALE_HINT : '');
  });
}

export function choose(
  board: Board,
  worker: Worker,
  details: Details,
  limit: number = DEFAULT_LIMIT,
  wip: HeldLimits = {},
): Op<readonly Pick[]> {
  return op('choose')(async (ctx) => {
    const listed = await ctx.use(conflictFirst(candidates(board, worker, wip), details));
    const found = new Map<number, Pick | undefined>();
    const pickFor = async (candidate: Candidate): Promise<Pick | undefined> => {
      if (!found.has(candidate.issue.number)) {
        found.set(candidate.issue.number, await ctx.use(pickOf(candidate, board, worker, details)));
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
