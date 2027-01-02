import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { WAIT_LABEL, claimRef, pullsByIssue } from '@better-effect/tools-pick';
import { firstLineOf } from '@better-effect/zf-job-contract';
import { LEASE_MS, WORK_STATE_NAMES, tried } from '@better-effect/zf-model';
import type { Board, IssueSnapshot, TrackerComment } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import type {
  HeldItem,
  HeldItems,
  IssueTrackerPort,
  Log,
  TrackerPacing,
} from '@better-effect/zf-ports';
import { EVENT_LABEL, holderOf, parseMarker } from '@better-effect/zf-process-rules';
import { holdsCheckCommand, kindTargetOf, waitsForPerson } from './intake-signs.ts';
import type { KindTarget } from './intake-signs.ts';
import { ERROR_MAX, FAILED_IN_ROW, PLAN_LABEL, itemsRead } from './intake-take.ts';

export const KINDS_PER_PASS = 20;

export interface KindsSet {
  readonly signed: ReadonlySet<number>;
  readonly labelled: number;
}
export interface KindPorts {
  readonly tracker: Pick<IssueTrackerPort, 'issue' | 'comments' | 'addLabel' | 'removeLabel'> &
    Pick<TrackerPacing, 'heldItems' | 'budget'>;
  readonly log: Log;
}
export interface KindInput {
  readonly board: Board;
  readonly now: number;
  readonly clears: boolean;
  readonly batch: number;
  readonly mayGoOn: () => boolean;
}
type End = { readonly wrote: boolean } & (
  | { readonly kind: 'set' | 'left' }
  | { readonly kind: 'failed'; readonly why: string }
);
type Read<A> =
  | { readonly kind: 'got'; readonly value: A }
  | { readonly kind: 'failed'; readonly why: string };
interface Work {
  readonly number: number;
  readonly target: KindTarget;
}
const LEFT: End = Object.freeze({ kind: 'left', wrote: false });
const failed = (
  why: string,
  wrote = false,
): { readonly kind: 'failed'; readonly why: string; readonly wrote: boolean } => ({
  kind: 'failed',
  why,
  wrote,
});

function freshIssue(
  ports: KindPorts,
  number: number,
  known: HeldItem | undefined,
): Op<Read<IssueSnapshot>> {
  return op('intake-kind-issue')(async (ctx): Promise<Read<IssueSnapshot>> => {
    if (known !== undefined) return { kind: 'got', value: known.issue };
    const read = await ctx.use(tried(mayOf(ports.tracker).issue(number)));
    return read.ok ? { kind: 'got', value: read.value } : failed(read.error.message);
  });
}

function freshComments(
  ports: KindPorts,
  number: number,
  known: HeldItem | undefined,
): Op<Read<readonly TrackerComment[]>> {
  return op('intake-kind-comments')(async (ctx): Promise<Read<readonly TrackerComment[]>> => {
    if (known?.comments !== undefined) return { kind: 'got', value: known.comments };
    const read = await ctx.use(tried(mayOf(ports.tracker).comments(number)));
    return read.ok ? { kind: 'got', value: read.value } : failed(read.error.message);
  });
}

function stillAsks(fresh: IssueSnapshot, target: KindTarget): boolean {
  const again = kindTargetOf(fresh);
  return fresh.state === 'open' && again?.label === target.label && again.inPlan === target.inPlan;
}

function isHeld(comments: readonly TrackerComment[], now: number): boolean {
  const markers = comments.flatMap((comment) => parseMarker(comment) ?? []);
  return holderOf(markers, now, LEASE_MS) !== undefined;
}

function dropsOf(fresh: IssueSnapshot, comments: readonly TrackerComment[]): readonly string[] {
  const unwaits =
    fresh.labels.includes(WAIT_LABEL) && holdsCheckCommand(fresh.body) && !waitsForPerson(comments);
  return unwaits ? [WAIT_LABEL, PLAN_LABEL] : [PLAN_LABEL];
}

function writeKind(
  ports: KindPorts,
  fresh: IssueSnapshot,
  label: string,
  drops: readonly string[],
): Op<End> {
  return op('intake-kind-write')(async (ctx): Promise<End> => {
    const { tracker, log } = ports;
    const { number } = fresh;
    const adds = !fresh.labels.includes(label);
    const removed = drops.filter((each) => fresh.labels.includes(each));
    const wrote = adds || removed.length > 0;
    if (adds) {
      const added = await ctx.use(tried(tracker.addLabel(number, label)));
      if (!added.ok) return failed(added.error.message, wrote);
    }
    for (const drop of removed) {
      const gone = await ctx.use(tried(tracker.removeLabel(number, drop)));
      if (!gone.ok) return failed(gone.error.message, wrote);
    }
    const back = await ctx.use(tried(tracker.issue(number)));
    if (!back.ok) return failed(back.error.message, wrote);
    const { labels } = back.value;
    if (!labels.includes(label) || drops.some((each) => labels.includes(each)))
      return failed('read-back', wrote);
    log.event({ event: 'kind-set', detail: { issue: number, label, removed: drops } });
    return { kind: 'set', wrote };
  });
}

function setOne(
  ports: KindPorts,
  input: KindInput,
  { number, target }: Work,
  known: HeldItem | undefined,
): Op<End> {
  return op('intake-kind-one')(async (ctx): Promise<End> => {
    const issue = await ctx.use(freshIssue(ports, number, known));
    if (issue.kind === 'failed') return failed(issue.why);
    const fresh = issue.value;
    if (!stillAsks(fresh, target)) return LEFT;
    if (!target.inPlan) return ctx.use(writeKind(ports, fresh, target.label, []));
    const comments = await ctx.use(freshComments(ports, number, known));
    if (comments.kind === 'failed') return failed(comments.why);
    if (isHeld(comments.value, input.now)) return LEFT;
    const drops = input.clears ? dropsOf(fresh, comments.value) : [];
    return ctx.use(writeKind(ports, fresh, target.label, drops));
  });
}

function rankOf({ label, inPlan }: KindTarget): number {
  if (inPlan) return 0;
  return label === EVENT_LABEL ? 1 : 2;
}

function byRank(left: Work, right: Work): number {
  const rank = rankOf(left.target) - rankOf(right.target);
  return rank === 0 ? left.number - right.number : rank;
}

function workOf(
  { board, clears }: KindInput,
  targets: ReadonlyMap<number, KindTarget>,
): readonly Work[] {
  const pulls = pullsByIssue(board.pulls);
  const isTaken = (number: number): boolean =>
    pulls.has(number) ||
    WORK_STATE_NAMES.some((state) => board.claimRefs.has(claimRef(state, number)));
  return board.issues
    .flatMap(({ number, labels }) => {
      const target = targets.get(number);
      if (target === undefined) return [];
      const stands = labels.includes(target.label) && !(clears && target.inPlan);
      return stands || (target.inPlan && isTaken(number)) ? [] : [{ number, target }];
    })
    .toSorted(byRank);
}

function failedInRow({ log }: KindPorts, issue: number, end: End, before: number): number {
  if (end.kind !== 'failed') return 0;
  const why = firstLineOf(end.why, ERROR_MAX);
  log.event({ event: 'kind-failed', detail: { issue, why } });
  return before + 1;
}

export function setKinds(ports: KindPorts, input: KindInput): Op<KindsSet> {
  return op('intake-set-kinds')(async (ctx) => {
    const targets = new Map(
      input.board.issues.flatMap((issue) => {
        const target = kindTargetOf(issue);
        return target === undefined ? [] : [[issue.number, target] as const];
      }),
    );
    const work = workOf(input, targets);
    let items: HeldItems = new Map();
    let labelled = 0;
    let written = 0;
    let inRow = 0;
    for (const [at, each] of work.entries()) {
      if (!input.mayGoOn() || inRow >= FAILED_IN_ROW || written >= KINDS_PER_PASS) break;
      if (input.batch > 0 && at % input.batch === 0) {
        const numbers = work.slice(at, at + input.batch).map((next) => next.number);
        items = await ctx.use(itemsRead(ports, numbers));
      }
      const end = await ctx.use(setOne(ports, input, each, items.get(each.number)));
      if (end.kind === 'set') labelled += 1;
      if (end.wrote) written += 1;
      inRow = failedInRow(ports, each.number, end, inRow);
    }
    return { signed: new Set(targets.keys()), labelled };
  });
}
