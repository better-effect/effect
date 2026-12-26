import { createHash } from 'node:crypto';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RoundGate, RunRecord } from '@better-effect/zf-model';
import { worktreeStamp } from '@better-effect/zf-work-order';
import type { FinishDeps } from './finish-types.ts';

const NO_TREE = 'no-tree';
const BODY_LIMIT = 266_240;

function digestOf(parts: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function treeOf(d: Pick<FinishDeps, 'git'>, run: RunRecord): Op<string> {
  return op('progress-tree')(async (ctx) => {
    if (run.worktree === null) return NO_TREE;
    const read = await ctx.use(settle(worktreeStamp(d, run.worktree.path)));
    return read.kind === 'ok' ? `${read.value.head} ${read.value.tree}` : NO_TREE;
  });
}

export function planCopyOf(round: number): string {
  return `plan-base-${String(round)}.md`;
}

type RoundDeps = Pick<FinishDeps, 'git' | 'files'>;

function planOf(d: RoundDeps, run: RunRecord, gate: RoundGate | undefined): Op<readonly string[]> {
  return op('progress-plan')(async (ctx) => {
    if (run.worktree !== null || gate === undefined) return [];
    const name = `logs/${planCopyOf(run.gateRounds + 1)}`;
    const read = await ctx.use(settle(d.files.readSafe(run.runDir, name, BODY_LIMIT)));
    const body = read.kind === 'ok' && read.value.kind === 'text' ? read.value.text : '';
    return [body, ...gate.findings.map((found) => found.what)];
  });
}

export function roundMarkOf(
  d: RoundDeps,
  run: RunRecord,
  input: {
    readonly cause: string;
    readonly lines: readonly string[];
    readonly gate?: RoundGate;
    readonly facts?: readonly string[];
  },
): Op<string> {
  return op('progress-round-mark')(async (ctx) => {
    const what = input.gate?.name ?? input.facts ?? input.lines;
    const plan = await ctx.use(planOf(d, run, input.gate));
    return digestOf(['round', input.cause, what, await ctx.use(treeOf(d, run)), ...plan]);
  });
}

export function pauseMarkOf(d: Pick<FinishDeps, 'git'>, run: RunRecord): Op<string> {
  return op('progress-pause-mark')(async (ctx) =>
    digestOf(['pause', run.issue, run.state, run.effectsDone, await ctx.use(treeOf(d, run))]),
  );
}

export function mergeMarkOf(run: RunRecord): string {
  return digestOf(['main-in-run', run.proposal?.head ?? NO_TREE]);
}

export function isKnownMark(run: RunRecord, mark: string | undefined): boolean {
  return mark !== undefined && run.progressMarks?.includes(mark) === true;
}

export function withMark(run: RunRecord, mark: string | undefined): RunRecord {
  return mark === undefined ? run : { ...run, progressMarks: [...(run.progressMarks ?? []), mark] };
}

export function noteStuck(
  d: Pick<FinishDeps, 'log'>,
  slot: string,
  run: RunRecord,
  cause: string,
): void {
  d.log.event({
    slot,
    runId: run.runId,
    event: 'run-no-progress',
    detail: { issue: run.issue, cause },
  });
}
