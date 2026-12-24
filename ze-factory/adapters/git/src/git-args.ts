import type { WorktreeAdd } from '@better-effect/zf-ports';

export const SUBMODULE_WORD = '--ignore-submodules=dirty';
export const STATUS_ARGS: readonly string[] = Object.freeze([
  'status',
  '--porcelain',
  '--untracked-files=normal',
  SUBMODULE_WORD,
]);
export const RESTORE_ARGS: readonly string[] = Object.freeze([
  '--literal-pathspecs',
  'restore',
  '--source=HEAD',
  '--staged',
  '--worktree',
  '--',
]);

export function ignoredArgsOf(paths: readonly string[], folded: boolean): readonly string[] {
  return [
    '--literal-pathspecs',
    'ls-files',
    '-z',
    '--others',
    '--ignored',
    '--exclude-standard',
    ...(folded ? ['--directory'] : []),
    '--',
    ...paths,
  ];
}

export const OPERATION_MARKS: readonly string[] = Object.freeze([
  'MERGE_HEAD',
  'REBASE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'BISECT_LOG',
  'rebase-merge',
  'rebase-apply',
  'sequencer',
  'BISECT_START',
]);
export const DIFF_ARGS: readonly string[] = Object.freeze([
  '-c',
  'core.quotePath=false',
  '--literal-pathspecs',
  'diff',
]);
export const DIFF_WORDS: readonly string[] = Object.freeze([
  SUBMODULE_WORD,
  '--binary',
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--no-renames',
  '--src-prefix=a/',
  '--dst-prefix=b/',
  '--full-index',
]);

export function diffArgsOf(staged: boolean, paths: readonly string[]): readonly string[] {
  return [
    ...DIFF_ARGS,
    ...(staged ? ['--cached'] : []),
    ...DIFF_WORDS,
    ...(paths.length === 0 ? [] : ['--', ...paths]),
  ];
}

export function worktreeArgs(input: WorktreeAdd): readonly string[] {
  switch (input.kind) {
    case 'new-branch':
      return ['worktree', 'add', '-b', input.branch, input.path, input.base];
    case 'branch':
      return ['worktree', 'add', input.path, input.branch];
    case 'detached':
      return ['worktree', 'add', '--detach', input.path, input.commitish];
    default:
      return input satisfies never;
  }
}
