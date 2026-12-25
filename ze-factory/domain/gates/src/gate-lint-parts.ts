import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_LINT_PARTS, attempt } from '@better-effect/zf-model';
import type { Command } from '@better-effect/zf-model';
import type { Gate } from './gate-run.ts';

export const LINT_PARTY = 'lint';
export const NO_TASKS_BEFORE = '--excludeTaskDependencies';
export const REPOSITORY_QUEUE_NAME = 'lint-types-repository';

export function changedFiles(g: Gate): Op<readonly string[] | undefined> {
  return op('gate-changed-files')(async (ctx) => {
    const diff = await ctx.use(attempt(g.d.git.diff(g.i.worktree, 'origin/main...HEAD', true)));
    if (diff.kind === 'failed') return undefined;
    return diff.value.split(/\r?\n/u).filter((line) => line.trim() !== '');
  });
}

function matches(pattern: string, files: readonly string[]): boolean {
  const made = settleSync(() => new RegExp(pattern, 'u'));
  return made.kind !== 'ok' || files.some((file) => made.value.test(file));
}

export function mayRunBeside(g: Gate, files: readonly string[] | undefined): boolean {
  const { beside, alone } = g.d.lintParts ?? DEFAULT_LINT_PARTS;
  return beside && files !== undefined && !alone.some((pattern) => matches(pattern, files));
}

export function runsBeside(g: Gate): Op<boolean> {
  return op('gate-runs-beside')(async (ctx) => {
    if (g.d.lintParts?.beside !== true) return false;
    return mayRunBeside(g, await ctx.use(changedFiles(g)));
  });
}

export function withNoTasksBefore(command: Command): Command {
  return [...command, NO_TASKS_BEFORE];
}
