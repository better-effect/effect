import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export const ASIDE_FILE = 'set-aside';

export function setAside(git: GitPort, path: string, why: string): Op<void> {
  return op('leftover-set-aside')(async (ctx) => {
    const text = `${new Date().toISOString()}\n${why}\n`;
    await ctx.use(attemptGit(git.writeGitFile(path, ASIDE_FILE, text)));
  });
}

export function asideAt(git: GitPort, path: string): Op<number | undefined> {
  return op('leftover-aside-at')(async (ctx) => {
    const read = await ctx.use(attemptGit(git.readGitFile(path, ASIDE_FILE)));
    if (!read.ok || read.value === undefined) return undefined;
    const at = Date.parse(read.value.split('\n')[0] ?? '');
    return Number.isNaN(at) ? 0 : at;
  });
}
