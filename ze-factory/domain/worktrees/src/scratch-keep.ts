import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import {
  ZERO_MODE,
  hiddenPathOf,
  holdsGitlink,
  isRegularChange,
  listsGitlink,
  rawEntriesOf,
} from './scratch-raw.ts';
import type { RawEntry } from './scratch-raw.ts';

export interface Staged {
  readonly path: string;
  readonly index: string;
}

export function nestedMessage(path: string): string {
  return `${path} holds a nested repository or worktree that a patch cannot hold`;
}

export function untrustedReason(git: GitPort, path: string): Op<string | undefined> {
  return op('scratch-untrusted-reason')(async (ctx) => {
    const admin = await ctx.use(attemptGit(git.adminDir(path)));
    if (!admin.ok) return `the git folder of ${path} cannot be checked: ${admin.detail}`;
    return admin.value === undefined
      ? `the git folder of ${path} is not the one that the main clone lists for it`
      : undefined;
  });
}

function nestedGitMessage(path: string, found: string): string {
  return `${path} holds a path named .git at ${found}`;
}

export function nestedGitReason(git: GitPort, path: string): Op<string | undefined> {
  return op('scratch-nested-git-reason')(async (ctx) => {
    const found = await ctx.use(attemptGit(git.nestedGitPaths(path)));
    if (!found.ok) return `the folders of ${path} cannot be searched for a .git: ${found.detail}`;
    const first = found.value[0];
    return first === undefined ? undefined : nestedGitMessage(path, first);
  });
}

export function stageFailedReason(git: GitPort, path: string, detail: string): Op<string> {
  return op('scratch-stage-failed-reason')(async (ctx) => {
    const found = await ctx.use(attemptGit(git.nestedGitPaths(path)));
    const first = found.ok ? found.value[0] : undefined;
    return first === undefined
      ? `the changes of ${path} cannot be staged: ${detail}`
      : nestedGitMessage(path, first);
  });
}

export function hiddenReason(git: GitPort, path: string): Op<string | undefined> {
  return op('scratch-hidden-reason')(async (ctx) => {
    const tags = await ctx.use(attemptGit(git.indexTags(path)));
    if (!tags.ok) return `the index flags of ${path} cannot be read: ${tags.detail}`;
    const hidden = hiddenPathOf(tags.value);
    return hidden === undefined
      ? undefined
      : `${path} has an edit that git does not see in ${hidden}, which is marked assume-unchanged or skip-worktree`;
  });
}

function entriesOf(
  git: GitPort,
  path: string,
  index: string | undefined,
): Op<readonly RawEntry[] | string> {
  return op('scratch-raw-entries')(async (ctx) => {
    const raw = await ctx.use(attemptGit(git.diffCachedRaw(path, index)));
    if (!raw.ok) return `the changes of ${path} cannot be read: ${raw.detail}`;
    return rawEntriesOf(raw.value) ?? `the changes of ${path} cannot be read: the list is broken`;
  });
}

export function stagedEntries(git: GitPort, staged: Staged): Op<readonly RawEntry[] | string> {
  return op('scratch-staged-entries')(async (ctx) => {
    const entries = await ctx.use(entriesOf(git, staged.path, staged.index));
    if (typeof entries === 'string') return entries;
    if (holdsGitlink(entries)) return nestedMessage(staged.path);
    const listed = await ctx.use(attemptGit(git.indexEntries(staged.path, staged.index)));
    if (!listed.ok) return `the index of ${staged.path} cannot be listed: ${listed.detail}`;
    if (listsGitlink(listed.value)) return nestedMessage(staged.path);
    return entries.length === 0 ? `the changes of ${staged.path} give an empty patch` : entries;
  });
}

function isDeletion(entry: RawEntry): boolean {
  return entry.newMode === ZERO_MODE;
}

export function stagedOnlyReason(
  git: GitPort,
  staged: Staged,
  copy: readonly RawEntry[],
): Op<string | undefined> {
  return op('scratch-staged-only-reason')(async (ctx) => {
    const real = await ctx.use(entriesOf(git, staged.path, undefined));
    if (typeof real === 'string') return real;
    const held = new Map(copy.map((each) => [each.path, each]));
    for (const entry of real) {
      if (entry.status === 'U') return `${staged.path} has an unmerged path ${entry.path}`;
      if (isDeletion(entry)) continue;
      const same = held.get(entry.path);
      if (same?.newSha !== entry.newSha || same.newMode !== entry.newMode) {
        return `${staged.path} has a staged version of ${entry.path} that the files do not hold`;
      }
    }
    return undefined;
  });
}

export function filterReason(
  git: GitPort,
  staged: Staged,
  copy: readonly RawEntry[],
): Op<string | undefined> {
  const regular = copy.filter(isRegularChange);
  return op('scratch-filter-reason')(async (ctx) => {
    const odd = regular.find((entry) => /[\n\r]/u.test(entry.path));
    if (odd !== undefined) return `${staged.path} has a path with a line break: ${odd.path}`;
    const hashed = await ctx.use(
      attemptGit(
        git.hashFiles(
          staged.path,
          regular.map((entry) => entry.path),
        ),
      ),
    );
    if (!hashed.ok) return `the files of ${staged.path} cannot be hashed: ${hashed.detail}`;
    const at = regular.findIndex((entry, each) => hashed.value[each] !== entry.newSha);
    const entry = regular[at];
    return entry === undefined
      ? undefined
      : `${staged.path} has bytes in ${entry.path} that a git attribute or filter changed when it was staged`;
  });
}
