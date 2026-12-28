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

interface TreeRead {
  readonly args: readonly string[];
  readonly tree: string;
  readonly code: number;
  readonly lines: readonly string[];
  readonly stderr: string;
}

interface TreeInput {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly guard: (cwd: string) => Op<void, GitError>;
}

function treeOf(input: TreeInput, ours: string, theirs: string): Op<TreeRead, GitError> {
  return op<{ errors: GitError }>('git-merge-tree')(async (ctx) => {
    const fault = refsFault([ours, theirs]);
    if (fault !== undefined) return ctx.fail(fault);
    await ctx.use(input.guard(input.mainClone));
    const args = ['merge-tree', '--write-tree', '--name-only', '--no-messages', ours, theirs];
    const output = await ctx.use(input.raw({ args, cwd: input.mainClone }));
    const lines = output.stdout.split('\n');
    return { args, tree: trimmed(lines[0] ?? ''), code: output.code, lines, stderr: output.stderr };
  });
}

function treeFailed(read: TreeRead): GitError {
  return new GitError({
    message: 'merge-check-failed',
    args: read.args,
    stderr: gitFailure(read.args, read.stderr, `exit ${String(read.code)}`).message,
  });
}

export function mergeCheckOf(input: TreeInput): GitPort['mergeCheck'] {
  return (ours, theirs) =>
    op<{ errors: GitError }>('git-merge-check')(async (ctx) => {
      const read = await ctx.use(treeOf(input, ours, theirs));
      if (TREE_ID.test(read.tree) && read.code === 0) return { kind: 'clean', tree: read.tree };
      if (TREE_ID.test(read.tree) && read.code === 1) {
        return {
          kind: 'conflict',
          tree: read.tree,
          files: linesOf(read.lines.slice(1).join('\n')),
        };
      }
      return ctx.fail(treeFailed(read));
    });
}

export function listCommitsOf(out: GitOut): GitPort['listCommits'] {
  return (cwd, range: CommitRange) =>
    op<{ errors: GitError }>('git-list-commits')(async (ctx) => {
      const fault = refsFault([range.include, ...range.exclude]);
      if (fault !== undefined) return ctx.fail(fault);
      if (range.since !== undefined && Number.isNaN(Date.parse(range.since))) {
        return ctx.fail(
          new GitError({ message: `since-invalid: ${range.since}`, args: ['since'], stderr: '' }),
        );
      }
      const args = [
        'rev-list',
        ...(range.noMerges ? ['--no-merges'] : []),
        ...(range.since === undefined ? [] : [`--since-as-filter=${range.since}`]),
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

export function mergedCommitOf(
  input: TreeInput & { readonly out: GitOut },
): GitPort['mergedCommit'] {
  return (ours, theirs, message) =>
    op<{ errors: GitError }>('git-merged-commit')(async (ctx) => {
      const read = await ctx.use(treeOf(input, ours, theirs));
      if (!TREE_ID.test(read.tree) || read.code > 1) return ctx.fail(treeFailed(read));
      const made = await ctx.use(
        input.out({
          args: ['commit-tree', read.tree, '-p', ours, '-p', theirs, '-m', message],
          cwd: input.mainClone,
        }),
      );
      return {
        sha: trimmed(made),
        conflicts: read.code === 1 ? linesOf(read.lines.slice(1).join('\n')) : [],
      };
    });
}
