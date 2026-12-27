import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { WAIT_LABEL, claimRef, pullsByIssue } from '@better-effect/tools-pick';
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
import { firstLineOf } from './intake-text.ts';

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
type End = { readonly kind: 'set' | 'left' } | { readonly kind: 'failed'; readonly why: string };
type Read<A> =
  | { readonly kind: 'got'; readonly value: A }
  | { readonly kind: 'failed'; readonly why: string };
interface Work {
  readonly number: number;
  readonly target: KindTarget;
}
const LEFT: End = Object.freeze({ kind: 'left' });
const SET: End = Object.freeze({ kind: 'set' });
const failed = (why: string): { readonly kind: 'failed'; readonly why: string } => ({
  kind: 'failed',
  why,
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
    if (!fresh.labels.includes(label)) {
      const wrote = await ctx.use(tried(tracker.addLabel(number, label)));
      if (!wrote.ok) return failed(wrote.error.message);
    }
    for (const drop of drops.filter((each) => fresh.labels.includes(each))) {
      const wrote = await ctx.use(tried(tracker.removeLabel(number, drop)));
      if (!wrote.ok) return failed(wrote.error.message);
    }
    const back = await ctx.use(tried(tracker.issue(number)));
    if (!back.ok) return failed(back.error.message);
    const { labels } = back.value;
    if (!labels.includes(label) || drops.some((each) => labels.includes(each)))
      return failed('read-back');
    log.event({ event: 'kind-set', detail: { issue: number, label, removed: drops } });
    return SET;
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
    if (issue.kind === 'failed') return issue;
    const fresh = issue.value;
    if (!stillAsks(fresh, target)) return LEFT;
    if (!target.inPlan) return ctx.use(writeKind(ports, fresh, target.label, []));
    const comments = await ctx.use(freshComments(ports, number, known));
    if (comments.kind === 'failed') return comments;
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
    .toSorted(byRank)
    .slice(0, KINDS_PER_PASS);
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
    let inRow = 0;
    for (const [at, each] of work.entries()) {
      if (!input.mayGoOn() || inRow >= FAILED_IN_ROW) break;
      if (input.batch > 0 && at % input.batch === 0) {
        const numbers = work.slice(at, at + input.batch).map((next) => next.number);
        items = await ctx.use(itemsRead(ports, numbers));
      }
      const end = await ctx.use(setOne(ports, input, each, items.get(each.number)));
      if (end.kind === 'set') labelled += 1;
      inRow = end.kind === 'failed' ? inRow + 1 : 0;
      if (end.kind === 'failed') {
        const why = firstLineOf(end.why, ERROR_MAX);
        ports.log.event({ event: 'kind-failed', detail: { issue: each.number, why } });
      }
    }
    return { signed: new Set(targets.keys()), labelled };
  });
}
