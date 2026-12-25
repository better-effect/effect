import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitPort, WorktreeEntry } from '@better-effect/zf-ports';
import { ownedIdle } from './leftover-owner.ts';
import type { OwnerScope } from './leftover-owner.ts';
import { inspectWork } from './leftover-work.ts';
import type { WorkRead } from './leftover-work.ts';
import type { MergedRule } from './merged-proof.ts';
import type { Pruned } from './worktree-plan.ts';

export const WORKTREE_CONFIG_WORD = 'git-config-refused: worktree';
export interface Candidate {
  readonly entry: WorktreeEntry;
  readonly branch: string;
  readonly remote: boolean;
  readonly name: string;
  readonly mark: string;
  readonly work: Extract<WorkRead, { kind: 'read' }>;
}

export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function inspectedCandidate(
  git: GitPort,
  input: {
    readonly entry: WorktreeEntry;
    readonly branch: string;
    readonly remote: boolean;
    readonly mark: string;
    readonly kept?: Pruned[];
    readonly quick?: 'commits' | 'work';
    readonly merged?: MergedRule | undefined;
  },
): Op<Candidate | undefined> {
  return op('leftover-inspected-candidate')(async (ctx) => {
    const { entry, mark } = input;
    const work = await ctx.use(
      inspectWork(git, {
        path: entry.path,
        branch: input.branch,
        remote: input.remote,
        ...(input.quick === undefined ? {} : { quick: input.quick }),
        ...(input.merged === undefined ? {} : { merged: input.merged }),
        ...(entry.branch === undefined ? {} : { pullBranch: entry.branch }),
      }),
    );
    if (work.kind === 'unknown') {
      if (work.detail.startsWith(WORKTREE_CONFIG_WORD)) {
        input.kept?.push({ path: entry.path, name: nameOf(entry.path), why: work.detail });
      }
      return undefined;
    }
    return {
      entry,
      branch: input.branch,
      remote: input.remote,
      name: nameOf(entry.path),
      mark,
      work,
    };
  });
}

export function candidateOf(
  git: GitPort,
  scope: OwnerScope,
  input: {
    readonly entry: WorktreeEntry;
    readonly branch: string;
    readonly remote: boolean;
    readonly kept?: Pruned[];
  },
): Op<Candidate | undefined> {
  return op('leftover-candidate')(async (ctx) => {
    const mark = await ctx.use(ownedIdle(git, scope, input.entry));
    if (mark === undefined) return undefined;
    return ctx.use(inspectedCandidate(git, { ...input, mark, merged: scope.merged }));
  });
}
