import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claimRef, pullsByIssue } from '@better-effect/tools-pick';
import type { ChainRoot, RootCode } from '@better-effect/zf-claims';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';
import type { Board, BoardFailure, BoardIssue } from '@better-effect/zf-model';
import type { BoardSource, Log } from '@better-effect/zf-ports';
import { isEventTitle } from '@better-effect/zf-process-rules';
import { ATTEMPT_FACTOR, FAILED_EVENT, deferReasonOf, takeOne, unstaged } from './intake-take.ts';
import type { TakePorts } from './intake-take.ts';
import type { DeferReason, SkipReason } from './intake-types.ts';
import { READ_LIMIT_MS } from './job-intake.ts';
import { classificationOf } from './classify-issues.ts';
import type { IntakePolicy } from './classify-issues.ts';
import { readBlockerRoots } from './unblock-roots.ts';

export const UNBLOCK_TAKE_EVENT = 'unblock-take';
export const UNBLOCK_PASS_EVENT = 'unblock-pass';
export const LEFT_MAX = 10;

export type LeftReason =
  | RootCode
  | DeferReason
  | SkipReason
  | 'open-pr'
  | 'not-on-board'
  | 'excluded-kind'
  | 'read-failed'
  | 'pass-full'
  | 'pass-stopped';

interface LeftRoot {
  readonly issue: number;
  readonly why: LeftReason;
}

interface Chosen {
  readonly issue: BoardIssue;
  readonly holds: number;
}

export interface UnblockPorts extends TakePorts {
  readonly board: BoardSource['board'];
}

export function logUnblock(
  log: Log,
  told: {
    readonly roots: number;
    readonly taken: number;
    readonly left: readonly LeftRoot[];
    readonly why?: 'no-lease' | 'board-unread';
  },
): void {
  const { roots, taken, left, why } = told;
  const reasons = new Map<string, number>();
  for (const each of left) reasons.set(each.why, (reasons.get(each.why) ?? 0) + 1);
  log.event({
    event: UNBLOCK_PASS_EVENT,
    detail: {
      roots,
      taken,
      reasons: Object.fromEntries(reasons),
      left: left.slice(0, LEFT_MAX).map((each) => ({ ...each })),
      ...(why === undefined ? {} : { why }),
    },
  });
}

function hasClaimRef(board: Board, issue: number): boolean {
  return WORK_STATE_NAMES.some((state) => board.claimRefs.has(claimRef(state, issue)));
}

function sortRoots(
  board: Board,
  roots: readonly ChainRoot[],
  policy: IntakePolicy | undefined,
): { readonly chosen: readonly Chosen[]; readonly left: readonly LeftRoot[] } {
  const pulls = pullsByIssue(board.pulls);
  const issues = new Map(board.issues.map((issue) => [issue.number, issue]));
  const chosen: Chosen[] = [];
  const left: LeftRoot[] = [];
  const reasonOf = (root: ChainRoot, issue: BoardIssue): LeftReason | undefined => {
    if (pulls.has(root.issue)) return 'open-pr';
    if (hasClaimRef(board, root.issue)) return 'claim-ref';
    if (!unstaged(issue.labels) || isEventTitle(issue.title)) return 'excluded-kind';
    if (policy !== undefined) {
      const result = classificationOf(issue, policy);
      if (result === 'held' || result === 'ambiguous' || result.length > 0) return 'classification';
    }
    return deferReasonOf(issue);
  };
  for (const root of roots) {
    const issue = issues.get(root.issue);
    if (root.code !== 'no-stage') left.push({ issue: root.issue, why: root.code });
    else if (issue === undefined) left.push({ issue: root.issue, why: 'not-on-board' });
    else {
      const why = reasonOf(root, issue);
      if (why === undefined) chosen.push({ issue, holds: root.holds });
      else left.push({ issue: root.issue, why });
    }
  }
  return { chosen, left };
}

function takeRoots(
  ports: UnblockPorts,
  chosen: readonly Chosen[],
  perPass: number,
  classifyFrom: number | undefined,
): Op<{ readonly taken: number; readonly left: readonly LeftRoot[] }> {
  return op('unblock-take-roots')(async (ctx) => {
    const left: LeftRoot[] = [];
    const most = perPass === 0 ? Number.POSITIVE_INFINITY : perPass;
    let taken = 0;
    let stopped = false;
    for (const [at, { issue, holds }] of chosen.entries()) {
      const { number } = issue;
      if (stopped || taken >= most || at >= most * ATTEMPT_FACTOR) {
        left.push({ issue: number, why: stopped ? 'pass-stopped' : 'pass-full' });
        continue;
      }
      const verdict = await ctx.use(
        takeOne(ports, issue, undefined, { skipsEvents: true, classifyFrom }),
      );
      if (verdict.kind === 'taken') {
        taken += 1;
        ports.log.event({ event: UNBLOCK_TAKE_EVENT, detail: { issue: number, holds } });
      } else if (verdict.kind === 'skipped') {
        left.push({ issue: number, why: verdict.why });
      } else {
        stopped = true;
        left.push({ issue: number, why: verdict.skip ?? 'read-failed' });
        ports.log.event({ event: FAILED_EVENT, detail: { issue: number, why: verdict.why } });
      }
    }
    return { taken, left };
  });
}

function readFacts(ports: UnblockPorts, now: number) {
  return op<{ errors: BoardFailure }>('unblock-facts')(async (ctx) => {
    const { board, details } = await ctx.use(ports.board(now));
    return { board, roots: await ctx.use(readBlockerRoots(board, details)) };
  });
}

export function unblockPass(
  ports: UnblockPorts,
  input: {
    readonly now: number;
    readonly perPass: number;
    readonly policy?: IntakePolicy | undefined;
  },
): Op<'done' | 'unread'> {
  return op('unblock-pass')(async (ctx): Promise<'done' | 'unread'> => {
    const read = await ctx.use(settle(timeout(readFacts(ports, input.now), READ_LIMIT_MS)));
    if (read.kind !== 'ok') {
      logUnblock(ports.log, { roots: 0, taken: 0, left: [], why: 'board-unread' });
      return 'unread';
    }
    const { board, roots } = read.value;
    const { chosen, left } = sortRoots(board, roots, input.policy);
    const done = await ctx.use(takeRoots(ports, chosen, input.perPass, input.policy?.start));
    logUnblock(ports.log, {
      roots: roots.length,
      taken: done.taken,
      left: [...done.left, ...left],
    });
    return 'done';
  });
}
