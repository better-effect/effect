import { err } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { GitError, REQUEST_BRANCH_WORDS, WIP_BRANCH_WORDS } from '@better-effect/zf-model';
import type {
  ChangedPath,
  CommitFacts,
  CommitRange,
  ConfigFinding,
  BranchCount,
  LocalBranch,
  MergeCheck,
  MergedCommit,
  TreeCommit,
  RemovedBranch,
  ProcessEntry,
  WorktreeAdd,
  WorktreeEntry,
} from '@better-effect/zf-ports';

export const FAKE_SHA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
export const FAKE_TREE = 'cccccccccccccccccccccccccccccccccccccccc';
export const FAKE_KEPT = 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
export const FAKE_SNAPSHOT = 'dddddddddddddddddddddddddddddddddddddddd';

export interface GitSeed {
  readonly head?: string;
  readonly status?: readonly string[];
  readonly branches?: Readonly<Record<string, LocalBranch>>;
  readonly remote?: Readonly<Record<string, string>>;
  readonly worktrees?: readonly WorktreeEntry[];
  readonly files?: Readonly<Record<string, string>>;
  readonly commonDir?: string;
  readonly changed?: readonly string[];
  readonly changedBy?: Readonly<Record<string, readonly string[]>>;
  readonly processes?: Readonly<Record<string, readonly ProcessEntry[]>>;
  readonly merge?: 'merged' | 'conflict';
  readonly commits?: number;
  readonly ranges?: Readonly<Record<string, number>>;
  readonly heads?: Readonly<Record<string, string>>;
  readonly mergeBases?: Readonly<Record<string, string>>;
  readonly ignored?: Readonly<Record<string, readonly string[]>>;
  readonly statuses?: Readonly<Record<string, readonly string[]>>;
  readonly changedPaths?: Readonly<Record<string, readonly ChangedPath[]>>;
  readonly stagedPaths?: readonly ChangedPath[];
  readonly marks?: Readonly<Record<string, string>>;
  readonly instances?: Readonly<Record<string, string>>;
  readonly logs?: Readonly<Record<string, readonly string[]>>;
  readonly own?: readonly string[];
  readonly diff?: string;
  readonly strayStatuses?: readonly string[];
  readonly ignoredFiles?: readonly string[];
  readonly diffCached?: string | readonly string[];
  readonly diffWorking?: string | readonly string[];
  readonly operation?: string;
  readonly operations?: Readonly<Record<string, string>>;
  readonly rawCached?: string;
  readonly rawReal?: string;
  readonly entries?: string;
  readonly tags?: string;
  readonly hashes?: Readonly<Record<string, string>>;
  readonly nested?: Readonly<Record<string, readonly string[]>>;
  readonly attributes?: Readonly<Record<string, string>>;
  readonly config?: Readonly<Record<string, string>>;
  readonly admins?: Readonly<Record<string, string | null>>;
  readonly gitFiles?: Readonly<Record<string, string>>;
  readonly mergeChecks?: Readonly<Record<string, MergeCheck>>;
  readonly mergedCommits?: Readonly<Record<string, MergedCommit>>;
  readonly treeCommit?: TreeCommit;
  readonly kept?: readonly string[];
  readonly snapshot?: CommitFacts;
  readonly commitFacts?: Readonly<Record<string, CommitFacts>>;
  readonly branchCounts?: Readonly<Record<string, BranchCount>>;
  readonly mergedBranches?: readonly RemovedBranch[];
  readonly commitLists?: Readonly<Record<string, readonly string[]>>;
  readonly parents?: Readonly<Record<string, readonly string[]>>;
  readonly known?: readonly string[];
  readonly configFindings?: Readonly<Record<string, readonly ConfigFinding[]>>;
}

const NOT_A_COMMIT = Object.freeze(/\^\{(?!commit\})[a-z]*\}$/u);
const RUNNER_REF: Readonly<RegExp> = Object.freeze(
  new RegExp(
    `^refs/heads/(claim/[a-z0-9]+(?:-[a-z0-9]+)*|zf-gates/(?:red|green)/issue-[0-9]+|${REQUEST_BRANCH_WORDS}|${WIP_BRANCH_WORDS})$`,
    'u',
  ),
);
export function branchOfRef(ref: string): string | undefined {
  return RUNNER_REF.exec(ref)?.[1];
}
export const REF_PATTERN = Object.freeze(/^refs\/[\w./*-]+$/u);
const PARENT_REF = Object.freeze(/^(.+)\^([1-9])$/u);

export function listKey(cwd: string, range: CommitRange): string {
  return `${cwd}|${range.include}|${range.exclude.join(',')}|${String(range.noMerges)}`;
}

export const SHA_FORM = Object.freeze(/^[0-9a-f]{40}$/u);

export function refused(message: string, args: readonly string[]): OpResult<never, GitError> {
  return err(new GitError({ message, args: [...args], stderr: '' }));
}

export function moveKeyed(map: Map<string, string>, from: string, to: string): void {
  const value = map.get(from);
  if (value === undefined) return;
  map.delete(from);
  map.set(to, value);
}

export function refInvalid(ref: string): boolean {
  return ref === '' || ref.startsWith('-');
}

export function gitRefs(
  seed: GitSeed,
  remote: ReadonlyMap<string, string>,
  headOf: () => string,
): {
  readonly shaOf: (ref: string) => string | undefined;
  readonly treeFor: (input: WorktreeAdd) => WorktreeEntry;
  readonly unknownSha: (ref: string) => boolean;
} {
  const named = (ref: string): string | undefined =>
    remote.get(ref) ?? seed.branches?.[ref]?.sha ?? (ref === 'HEAD' ? headOf() : undefined);
  const shaOf = (ref: string): string | undefined => {
    if (NOT_A_COMMIT.test(ref)) return undefined;
    const parent = PARENT_REF.exec(ref);
    if (parent === null) return named(ref);
    const [, from = '', at = '1'] = parent;
    return seed.parents?.[named(from) ?? from]?.[Number(at) - 1];
  };
  const treeFor = (input: WorktreeAdd): WorktreeEntry => {
    switch (input.kind) {
      case 'new-branch':
        return { path: input.path, head: shaOf(input.base) ?? headOf(), branch: input.branch };
      case 'branch':
        return {
          path: input.path,
          head: seed.branches?.[input.branch]?.sha ?? headOf(),
          branch: input.branch,
        };
      case 'detached':
        return {
          path: input.path,
          head:
            shaOf(input.commitish) ??
            (/^[0-9a-f]{40}$/u.test(input.commitish) ? input.commitish : headOf()),
          branch: undefined,
        };
      default:
        return input satisfies never;
    }
  };
  const unknownSha = (ref: string): boolean =>
    seed.known !== undefined && SHA_FORM.test(ref) && !seed.known.includes(ref);
  return { shaOf, treeFor, unknownSha };
}
