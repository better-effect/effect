import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import type { ChangedPath, GitPort } from '@better-effect/zf-ports';
import { formOf } from './airlocks/stage-files.ts';
import { gitFailure, settled } from './git-call.ts';

export const CHANGED_ARGS: readonly string[] = Object.freeze([
  'status',
  '--porcelain=v2',
  '-z',
  '--untracked-files=all',
  '--no-renames',
  '--ignore-submodules=none',
]);
export const STAGE_PATH_ARGS: readonly string[] = Object.freeze([
  '--literal-pathspecs',
  'add',
  '--all',
  '--',
]);

export const KNOWN_PATH_ARGS: readonly string[] = Object.freeze([
  '--literal-pathspecs',
  'ls-files',
  '-z',
  '--cached',
  '--others',
  '--',
]);
export const REMOVE_PATH_ARGS: readonly string[] = Object.freeze([
  '--literal-pathspecs',
  'rm',
  '--quiet',
  '--ignore-unmatch',
  '--',
]);

export const RESTORE_UNSTAGED_ARGS: readonly string[] = Object.freeze([
  '--literal-pathspecs',
  'restore',
  '--worktree',
  '--',
]);

export const SWITCH_ARGS: readonly string[] = Object.freeze(['switch', '--quiet']);
export const DETACH_ARGS: readonly string[] = Object.freeze(['checkout', '--detach', '--quiet']);
const SHA_FORM = Object.freeze(/^[0-9a-f]{40}$/u);
const ABSENT = '000000';
const PLAIN = '100644';
const EXECUTABLE = '100755';
const TRACKED_FIELDS = 8;
const UNMERGED_FIELDS = 10;
const RENAMED_FIELDS = 9;
const SUBMODULE_FIELD = 2;
const HEAD_MODE_FIELD = 3;
const INDEX_MODE_FIELD = 4;
const WORKTREE_MODE_FIELD = 5;

export type EditMethods = Pick<
  GitPort,
  | 'changedPaths'
  | 'stagedPaths'
  | 'stagePaths'
  | 'restoreUnstaged'
  | 'removePaths'
  | 'checkoutDetached'
  | 'checkoutBranch'
>;

export interface EditInput {
  readonly checked: (cwd: string, args: readonly string[]) => Op<string, GitError>;
}

export type ChangedEntry =
  | { readonly kind: 'decided'; readonly path: string; readonly regular: boolean }
  | { readonly kind: 'untracked'; readonly path: string };

export type ChangedParse =
  | { readonly kind: 'parsed'; readonly entries: readonly ChangedEntry[] }
  | { readonly kind: 'unknown'; readonly record: string };

export function regularModes(head: string, index: string, work: string): boolean {
  const present = [head, index, work].filter((mode) => mode !== ABSENT);
  const [first] = present;
  if (first === undefined || !present.every((mode) => mode === first)) return false;
  return first === PLAIN || (first === EXECUTABLE && head !== ABSENT);
}

function trackedEntry(record: string): ChangedEntry {
  const fields = record.split(' ');
  const submodule = fields[SUBMODULE_FIELD] ?? '';
  const regular =
    !submodule.startsWith('S') &&
    regularModes(
      fields[HEAD_MODE_FIELD] ?? '',
      fields[INDEX_MODE_FIELD] ?? '',
      fields[WORKTREE_MODE_FIELD] ?? '',
    );
  return { kind: 'decided', path: fields.slice(TRACKED_FIELDS).join(' '), regular };
}

function recordEntry(record: string): ChangedEntry | undefined {
  switch (record.charAt(0)) {
    case '1':
      return trackedEntry(record);
    case 'u':
      return {
        kind: 'decided',
        path: record.split(' ').slice(UNMERGED_FIELDS).join(' '),
        regular: false,
      };
    case '?':
      return { kind: 'untracked', path: record.slice(2) };
    default:
      return undefined;
  }
}

export function parseChanged(output: string): ChangedParse {
  const records = output.split('\0').filter((record) => record !== '');
  const entries: ChangedEntry[] = [];
  for (let at = 0; at < records.length; at += 1) {
    const record = records[at] ?? '';
    if (record.startsWith('2 ')) {
      const renamed = record.split(' ').slice(RENAMED_FIELDS).join(' ');
      entries.push({ kind: 'decided', path: renamed, regular: false });
      at += 1;
      continue;
    }
    if (record.startsWith('! ')) continue;
    const entry = recordEntry(record);
    if (entry === undefined) return { kind: 'unknown', record };
    entries.push(entry);
  }
  return { kind: 'parsed', entries };
}

const UNSTAGED_CODE = '.';

export function stagedRecords(output: string): string {
  return output
    .split('\0')
    .filter(
      (record) =>
        record.startsWith('u ') || (record.startsWith('1 ') && record.charAt(2) !== UNSTAGED_CODE),
    )
    .join('\0');
}

export function editMethods(input: EditInput): EditMethods {
  const { checked } = input;
  const formed = (cwd: string, entry: ChangedEntry): Op<ChangedPath, GitError> =>
    op<{ errors: GitError }>('git-changed-form')(async (ctx) => {
      if (entry.kind === 'decided') return { path: entry.path, regular: entry.regular };
      const form = await ctx.use(settled(formOf(path.join(cwd, entry.path))));
      return { path: entry.path, regular: form === 'regular' };
    });
  const listed = (output: string, cwd: string): Op<readonly ChangedPath[], GitError> =>
    op<{ errors: GitError }>('git-listed-paths')(async (ctx) => {
      const parsed = parseChanged(output);
      if (parsed.kind === 'unknown') {
        return ctx.fail(
          gitFailure(
            CHANGED_ARGS,
            '',
            `the status holds the record ${JSON.stringify(parsed.record)}`,
          ),
        );
      }
      const found: ChangedPath[] = [];
      for (const entry of parsed.entries) found.push(await ctx.use(formed(cwd, entry)));
      return found.toSorted((left, right) => (left.path < right.path ? -1 : 1));
    });
  const changedPaths: GitPort['changedPaths'] = (cwd) =>
    op<{ errors: GitError }>('git-changed-paths')(async (ctx) =>
      ctx.use(listed(await ctx.use(checked(cwd, CHANGED_ARGS)), cwd)),
    );
  const stagedPaths: GitPort['stagedPaths'] = (cwd) =>
    op<{ errors: GitError }>('git-staged-paths')(async (ctx) =>
      ctx.use(listed(stagedRecords(await ctx.use(checked(cwd, CHANGED_ARGS))), cwd)),
    );
  const stagePaths: GitPort['stagePaths'] = (cwd, paths) =>
    op<{ errors: GitError }>('git-stage-paths')(async (ctx) => {
      if (paths.length === 0) return;
      const names = await ctx.use(checked(cwd, [...KNOWN_PATH_ARGS, ...paths]));
      const known = new Set(names.split('\0').filter((name) => name !== ''));
      const present = paths.filter((name) => known.has(name));
      if (present.length === 0) return;
      await ctx.use(checked(cwd, [...STAGE_PATH_ARGS, ...present]));
    });
  const removePaths: GitPort['removePaths'] = (cwd, paths) =>
    op<{ errors: GitError }>('git-remove-paths')(async (ctx) => {
      if (paths.length === 0) return;
      await ctx.use(checked(cwd, [...REMOVE_PATH_ARGS, ...paths]));
    });
  const restoreUnstaged: GitPort['restoreUnstaged'] = (cwd, paths) =>
    op<{ errors: GitError }>('git-restore-unstaged')(async (ctx) => {
      if (paths.length === 0) return;
      await ctx.use(checked(cwd, [...RESTORE_UNSTAGED_ARGS, ...paths]));
    });
  const checkoutDetached: GitPort['checkoutDetached'] = (cwd, sha) =>
    op<{ errors: GitError }>('git-checkout-detached')(async (ctx) => {
      if (!SHA_FORM.test(sha)) {
        return ctx.fail(gitFailure([...DETACH_ARGS, sha], '', 'git-checkout-sha-refused'));
      }
      await ctx.use(checked(cwd, [...DETACH_ARGS, sha, '--']));
    });
  const checkoutBranch: GitPort['checkoutBranch'] = (cwd, branch, base) =>
    op<{ errors: GitError }>('git-checkout-branch')(async (ctx) => {
      const words = base === undefined ? [branch] : ['-c', branch, base];
      if ([branch, base ?? branch].some((word) => word === '' || word.startsWith('-'))) {
        return ctx.fail(gitFailure([...SWITCH_ARGS, ...words], '', 'git-switch-name-refused'));
      }
      await ctx.use(checked(cwd, [...SWITCH_ARGS, ...words]));
    });
  return {
    changedPaths,
    stagedPaths,
    stagePaths,
    restoreUnstaged,
    removePaths,
    checkoutDetached,
    checkoutBranch,
  };
}
