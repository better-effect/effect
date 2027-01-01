import { STAGE_PREFIX } from '@better-effect/zf-process-rules';
import { WAIT_LABEL, claimRef, isModelDecision, pullsByIssue } from '@better-effect/tools-pick';
import type { Blocker, Board, Issue } from '@better-effect/tools-pick';
import { DECISION_LABEL } from './candidate-check.ts';

export type RootCode =
  | 'wait-owner'
  | 'wait-batch'
  | 'open-decision'
  | 'no-stage'
  | 'claim-ref'
  | 'cooldown'
  | 'blockers-unread'
  | 'in-stage';

export type HoldCode = RootCode | 'blocker-no-stage' | 'blocker-in-stage';

export interface ChainInput {
  readonly board: Board;
  readonly blockers: (issue: number) => readonly Blocker[] | undefined;
  readonly cooling: (line: { readonly number: number; readonly state: string }) => boolean;
  readonly throughUnstaged?: boolean;
}

export interface ChainRoot {
  readonly issue: number;
  readonly code: RootCode;
  readonly holds: number;
}

export interface FlowChain {
  readonly issues: number;
  readonly reasons: Readonly<Record<string, number>>;
  readonly roots: readonly ChainRoot[];
}

type Labelled = Pick<Blocker, 'number' | 'labels'>;

type Hold =
  | { readonly kind: 'root'; readonly code: RootCode }
  | { readonly kind: 'blocked'; readonly by: readonly Blocker[] };

function stageIn(item: Labelled): string | undefined {
  return item.labels.find((label) => label.startsWith(STAGE_PREFIX))?.slice(STAGE_PREFIX.length);
}

function ownCode(input: ChainInput, item: Labelled): RootCode | undefined {
  if (item.labels.includes(WAIT_LABEL)) return 'wait-owner';
  if (item.labels.includes('wait:batch')) return 'wait-batch';
  if (item.labels.includes(DECISION_LABEL)) return 'open-decision';
  const state = stageIn(item);
  if (state === undefined) return 'no-stage';
  if (input.board.claimRefs.has(claimRef(state, item.number))) return 'claim-ref';
  return input.cooling({ number: item.number, state }) ? 'cooldown' : undefined;
}

function holdOn(input: ChainInput, item: Labelled, issue: Issue | undefined): Hold {
  const own = ownCode(input, item);
  const passes = own === 'no-stage' && input.throughUnstaged === true;
  if (own !== undefined && !passes) return { kind: 'root', code: own };
  const code = own ?? 'in-stage';
  if (issue === undefined || issue.blockedBy === 0) return { kind: 'root', code };
  const read = input.blockers(item.number);
  if (read === undefined) return { kind: 'root', code: 'blockers-unread' };
  const by = read.filter((blocker) => blocker.open && !isModelDecision(blocker));
  return by.length === 0 ? { kind: 'root', code } : { kind: 'blocked', by };
}

function reasonOf(hold: Hold): HoldCode {
  if (hold.kind === 'root') return hold.code;
  const work = hold.by.filter((blocker) => !blocker.labels.includes(DECISION_LABEL));
  if (work.length === 0) return 'open-decision';
  return work.some((blocker) => stageIn(blocker) === undefined)
    ? 'blocker-no-stage'
    : 'blocker-in-stage';
}

function rootsUnder(
  holdFor: (item: Labelled) => Hold,
  start: Issue,
): ReadonlyMap<number, RootCode> {
  const roots = new Map<number, RootCode>();
  const seen = new Set([start.number]);
  const open: Labelled[] = [start];
  for (let item = open.pop(); item !== undefined; item = open.pop()) {
    const hold = holdFor(item);
    if (hold.kind === 'root') {
      roots.set(item.number, hold.code);
      continue;
    }
    for (const blocker of hold.by) {
      if (seen.has(blocker.number)) continue;
      seen.add(blocker.number);
      open.push(blocker);
    }
  }
  return roots;
}

function byHolds(left: ChainRoot, right: ChainRoot): number {
  return left.holds === right.holds ? left.issue - right.issue : right.holds - left.holds;
}

export function blockerRootsOf(
  board: Pick<Board, 'pulls'>,
  roots: readonly ChainRoot[],
): readonly ChainRoot[] {
  const pulls = pullsByIssue(board.pulls);
  return roots.filter(({ issue, holds }) => holds > Number(pulls.has(issue)));
}

export function flowChainOf(input: ChainInput): FlowChain {
  const { board } = input;
  const onBoard = new Map(board.issues.map((issue) => [issue.number, issue]));
  const holds = new Map<number, Hold>();
  const holdFor = (item: Labelled): Hold => {
    const known = holds.get(item.number);
    if (known !== undefined) return known;
    const found = holdOn(input, item, onBoard.get(item.number));
    holds.set(item.number, found);
    return found;
  };
  const pulls = pullsByIssue(board.pulls);
  const waiting = board.issues.filter((issue) => pulls.has(issue.number));
  const reasons = new Map<string, number>();
  const roots = new Map<number, ChainRoot>();
  for (const issue of waiting) {
    const reason = reasonOf(holdFor(issue));
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    for (const [root, code] of rootsUnder(holdFor, issue)) {
      roots.set(root, { issue: root, code, holds: (roots.get(root)?.holds ?? 0) + 1 });
    }
  }
  return {
    issues: waiting.length,
    reasons: Object.fromEntries([...reasons].toSorted(([a], [b]) => a.localeCompare(b))),
    roots: [...roots.values()].toSorted(byHolds),
  };
}
