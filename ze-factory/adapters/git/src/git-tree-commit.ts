import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort, TreeCommitAsk } from '@better-effect/zf-ports';
import { STAGE_INDEX, makeStageFolder, removeStageFolder } from './airlocks/stage-files.ts';
import { gitFailure, settled, trimmed } from './git-call.ts';
import type { GitOut, GitRaw } from './git-call.ts';
import { mergeCheckOf, refsFault } from './git-merge-check.ts';

export const TREE_COMMIT_LIMIT_MS = 120_000;

interface TreeCommitInput {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly out: GitOut;
  readonly guard: (cwd: string) => Op<void, GitError>;
  readonly commonOf: () => Op<string, GitError>;
}

type Patched =
  | { readonly kind: 'tree'; readonly tree: string }
  | { readonly kind: 'refused'; readonly why: string };

function patchedTree(
  input: TreeCommitInput,
  tree: string,
  patch: string | undefined,
): Op<Patched, GitError> {
  const { mainClone: cwd, raw, out } = input;
  return op<{ errors: GitError }>('git-patched-tree')(async (ctx) => {
    if (patch === undefined) return { kind: 'tree', tree };
    const folder = await ctx.use(settled(makeStageFolder(await ctx.use(input.commonOf()))));
    try {
      const env = { GIT_INDEX_FILE: path.join(folder, STAGE_INDEX) };
      await ctx.use(out({ args: ['read-tree', tree], cwd, env }));
      const args = ['apply', '--cached', '--whitespace=nowarn', '-'];
      const applied = await ctx.use(
        raw({ args, cwd, env, stdin: patch, timeout: TREE_COMMIT_LIMIT_MS }),
      );
      if (applied.code !== 0) {
        return { kind: 'refused', why: gitFailure(args, applied.stderr, 'no text').message };
      }
      return {
        kind: 'tree',
        tree: trimmed(await ctx.use(out({ args: ['write-tree'], cwd, env }))),
      };
    } finally {
      removeStageFolder(folder);
    }
  });
}

function shaOf(input: TreeCommitInput, ref: string): Op<string | undefined, GitError> {
  return op<{ errors: GitError }>('git-tree-commit-ref')(async (ctx) => {
    const args = ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`];
    const found = await ctx.use(input.raw({ args, cwd: input.mainClone }));
    return found.code === 0 ? trimmed(found.stdout) : undefined;
  });
}

type Shas =
  | { readonly kind: 'shas'; readonly shas: readonly string[] }
  | { readonly kind: 'refused'; readonly why: string };

function shasOf(input: TreeCommitInput, refs: readonly string[]): Op<Shas, GitError> {
  return op<{ errors: GitError }>('git-tree-commit-refs')(async (ctx) => {
    const shas: string[] = [];
    for (const ref of refs) {
      const sha = await ctx.use(shaOf(input, ref));
      if (sha === undefined) return { kind: 'refused', why: `no commit ${ref}` };
      shas.push(sha);
    }
    return { kind: 'shas', shas };
  });
}

export function treeCommitOf(input: TreeCommitInput): GitPort['treeCommit'] {
  const { mainClone: cwd, raw, out, guard } = input;
  const mergeCheck = mergeCheckOf({ mainClone: cwd, raw, guard });
  return (ask: TreeCommitAsk) =>
    op<{ errors: GitError }>('git-tree-commit')(async (ctx) => {
      const refs = [ask.ours, ...(ask.theirs === undefined ? [] : [ask.theirs])];
      const fault = refsFault(refs);
      if (fault !== undefined) return ctx.fail(fault);
      await ctx.use(guard(cwd));
      const found = await ctx.use(shasOf(input, refs));
      if (found.kind === 'refused') return found;
      const [ours = '', theirs] = found.shas;
      let base = `${ours}^{tree}`;
      if (theirs !== undefined) {
        const merged = await ctx.use(mergeCheck(ours, theirs));
        if (merged.kind === 'conflict') return { kind: 'conflict', files: merged.files };
        base = merged.tree;
      }
      const patched = await ctx.use(patchedTree(input, base, ask.patch));
      if (patched.kind === 'refused') return patched;
      const parents = found.shas.flatMap((sha) => ['-p', sha]);
      const args = ['commit-tree', patched.tree, ...parents, '-m', ask.message];
      const sha = trimmed(await ctx.use(out({ args, cwd })));
      return { kind: 'made', sha, ours, theirs };
    });
}
