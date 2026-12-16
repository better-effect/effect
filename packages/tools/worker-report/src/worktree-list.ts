export const BRANCH_PREFIX = 'refs/heads/';

export interface ListedWorktree {
  readonly path: string;
  readonly branch: string | undefined;
}

export function parseWorktreeList(text: string): readonly ListedWorktree[] {
  return text
    .split('\n\n')
    .map((block) => block.split('\n'))
    .filter((lines) => !lines.some((line) => line.startsWith('prunable')))
    .flatMap((lines) => {
      const path = lines.find((line) => line.startsWith('worktree '))?.slice('worktree '.length);
      const ref = lines.find((line) => line.startsWith('branch '))?.slice('branch '.length);
      if (path === undefined) return [];
      return [
        {
          path,
          branch: ref?.startsWith(BRANCH_PREFIX) === true ? ref.slice(BRANCH_PREFIX.length) : ref,
        },
      ];
    });
}

export function changedPaths(text: string, skip: number): readonly string[] {
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.slice(skip));
}
