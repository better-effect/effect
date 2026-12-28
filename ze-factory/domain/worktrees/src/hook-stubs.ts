import { recover } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { RunFiles } from '@better-effect/zf-state';

const HOOKS = '.husky';
const STUBS = `${HOOKS}/_`;
export const STUB_NAMES: readonly string[] = Object.freeze([
  'applypatch-msg',
  'commit-msg',
  'post-applypatch',
  'post-checkout',
  'post-commit',
  'post-merge',
  'post-rewrite',
  'pre-applypatch',
  'pre-auto-gc',
  'pre-commit',
  'pre-merge-commit',
  'pre-push',
  'pre-rebase',
  'prepare-commit-msg',
]);

export function dropEmptyStubs(files: RunFiles, worktree: string): Op<readonly string[]> {
  const listed = (folder: string): Op<readonly string[]> =>
    recover(files.list(`${worktree}/${folder}`), { StateError: (): readonly string[] => [] });
  return op('drop-empty-stubs')(async (ctx) => {
    const scripts = await ctx.use(listed(HOOKS));
    if (!scripts.some((name) => STUB_NAMES.includes(name))) return [];
    const stubs = await ctx.use(listed(STUBS));
    const empty = stubs.filter((name) => STUB_NAMES.includes(name) && !scripts.includes(name));
    const dropped: string[] = [];
    for (const name of empty) {
      const gone = await ctx.use(settle(files.remove(`${worktree}/${STUBS}/${name}`)));
      if (gone.kind === 'ok') dropped.push(name);
    }
    return dropped;
  });
}
