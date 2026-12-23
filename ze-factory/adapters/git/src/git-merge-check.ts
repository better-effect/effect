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

export function branchCountOf(out: GitOut, mainClone: string): GitPort['branchCount'] {
  return (pattern, mergedInto) =>
    op<{ errors: GitError }>('git-branch-count')(async (ctx) => {
      const fault = refsFault([pattern, mergedInto]);
      if (fault !== undefined) return ctx.fail(fault);
      const listed = (extra: readonly string[]): readonly string[] => [
        'for-each-ref',
        '--format=%(refname)',
        ...extra,
        `refs/heads/${pattern}`,
      ];
      const all = linesOf(await ctx.use(out({ args: listed([]), cwd: mainClone })));
      const merged = linesOf(
        await ctx.use(out({ args: listed(['--merged', mergedInto]), cwd: mainClone })),
      );
      return { all: all.length, merged: merged.length };
    });
}

export function mergedCommitOf(input: {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly out: GitOut;
  readonly guard: (cwd: string) => Op<void, GitError>;
}): GitPort['mergedCommit'] {
  return (ours, theirs, message) =>
    op<{ errors: GitError }>('git-merged-commit')(async (ctx) => {
      const fault = refsFault([ours, theirs]);
      if (fault !== undefined) return ctx.fail(fault);
      await ctx.use(input.guard(input.mainClone));
      const args = ['merge-tree', '--write-tree', '--name-only', '--no-messages', ours, theirs];
      const output = await ctx.use(input.raw({ args, cwd: input.mainClone }));
      const lines = output.stdout.split('\n');
      const tree = trimmed(lines[0] ?? '');
      if (!TREE_ID.test(tree) || output.code > 1) {
        return ctx.fail(
          new GitError({
            message: 'merge-check-failed',
            args,
            stderr: gitFailure(args, output.stderr, `exit ${String(output.code)}`).message,
          }),
        );
      }
      const made = await ctx.use(
        input.out({
          args: ['commit-tree', tree, '-p', ours, '-p', theirs, '-m', message],
          cwd: input.mainClone,
        }),
      );
      return {
        sha: trimmed(made),
        conflicts: output.code === 1 ? linesOf(lines.slice(1).join('\n')) : [],
      };
    });
}
