import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { CommitRange, GitPort } from '@better-effect/zf-ports';
import { gitFailure, trimmed } from './git-call.ts';
import type { GitOut, GitRaw } from './git-call.ts';
import { linesOf } from './git-parse.ts';

const TREE_ID = Object.freeze(/^[0-9a-f]{40}$/u);

function refInvalid(ref: string): GitError {
  return new GitError({ message: `ref-invalid: ${ref}`, args: ['ref'], stderr: '' });
}

export function refsFault(refs: readonly string[]): GitError | undefined {
  const bad = refs.find((ref) => ref === '' || ref.startsWith('-'));
  return bad === undefined ? undefined : refInvalid(bad);
}

export function mergeCheckOf(input: {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly guard: (cwd: string) => Op<void, GitError>;
}): GitPort['mergeCheck'] {
  return (ours, theirs) =>
    op<{ errors: GitError }>('git-merge-check')(async (ctx) => {
      const fault = refsFault([ours, theirs]);
      if (fault !== undefined) return ctx.fail(fault);
      await ctx.use(input.guard(input.mainClone));
      const args = ['merge-tree', '--write-tree', '--name-only', '--no-messages', ours, theirs];
      const output = await ctx.use(input.raw({ args, cwd: input.mainClone }));
      const lines = output.stdout.split('\n');
      const tree = trimmed(lines[0] ?? '');
      if (TREE_ID.test(tree) && output.code === 0) return { kind: 'clean', tree };
      if (TREE_ID.test(tree) && output.code === 1) {
        return { kind: 'conflict', tree, files: linesOf(lines.slice(1).join('\n')) };
      }
      return ctx.fail(
        new GitError({
          message: 'merge-check-failed',
          args,
          stderr: gitFailure(args, output.stderr, `exit ${String(output.code)}`).message,
        }),
      );
    });
}

export function listCommitsOf(out: GitOut): GitPort['listCommits'] {
  return (cwd, range: CommitRange) =>
    op<{ errors: GitError }>('git-list-commits')(async (ctx) => {
      const fault = refsFault([range.include, ...range.exclude]);
      if (fault !== undefined) return ctx.fail(fault);
      const args = [
        'rev-list',
        ...(range.noMerges ? ['--no-merges'] : []),
        range.include,
        ...(range.exclude.length === 0 ? [] : ['--not', ...range.exclude]),
      ];
      return linesOf(await ctx.use(out({ args, cwd })));
    });
}

export function parentsOfCommit(out: GitOut): GitPort['parentsOf'] {
  return (cwd, sha) =>
    op<{ errors: GitError }>('git-parents-of')(async (ctx) => {
      const fault = refsFault([sha]);
      if (fault !== undefined) return ctx.fail(fault);
      const line = await ctx.use(
        out({ args: ['rev-list', '--parents', '-n', '1', sha, '--'], cwd }),
      );
      return trimmed(line).split(/\s+/u).slice(1);
    });
}
