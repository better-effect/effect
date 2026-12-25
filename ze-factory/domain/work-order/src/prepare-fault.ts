import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { PREPARE_FAULT_FILE, PREPARE_FAULT_WHAT } from '@better-effect/zf-worktrees';
import { INPUTS_FOLDER } from './inputs.ts';
import type { InputFile } from './inputs.ts';

const BRANCH_RANGE = 'origin/main...HEAD';

export function branchChangesOf(
  git: Pick<GitPort, 'diff'>,
  worktree: string,
): Op<readonly string[] | undefined> {
  return op('prepare-branch-changes')(async (ctx) => {
    const read = await ctx.use(attemptGit(git.diff(worktree, BRANCH_RANGE, true)));
    if (!read.ok) return undefined;
    return read.value.split(/\r?\n/u).filter((line) => line.trim() !== '');
  });
}

export function prepareFaultFile(text: string): InputFile {
  return {
    name: PREPARE_FAULT_FILE,
    path: `${INPUTS_FOLDER}/${PREPARE_FAULT_FILE}`,
    what: PREPARE_FAULT_WHAT,
    text,
  };
}
