import path from 'node:path';
import { map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { listEntries, readText, realPath } from '@better-effect/tools-io';
import type { GitError } from '@better-effect/zf-model';
import { gitFailure, trimmed } from './git-call.ts';
import type { GitOut, GitRaw } from './git-call.ts';

export interface AdminTools {
  readonly adminOf: (folder: string) => Op<string | undefined, GitError>;
  readonly adminFor: (folder: string) => Op<string, GitError>;
  readonly pinOf: (folder: string) => Op<readonly string[], GitError>;
}

export interface AdminInput {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly out: GitOut;
}

export const WORKTREES_FOLDER = 'worktrees';
export const POINTER_FILE = 'gitdir';

function realOr(target: string): string {
  const real = realPath(target);
  return real.kind === 'ok' ? real.value : path.resolve(target);
}

function pointersTo(common: string, folder: string): readonly string[] {
  const root = path.join(common, WORKTREES_FOLDER);
  const listed = listEntries(root);
  if (listed.kind !== 'ok') return [];
  const found: string[] = [];
  for (const entry of listed.value) {
    if (entry.kind !== 'directory') continue;
    const dir = path.join(root, entry.name);
    const text = readText(path.join(dir, POINTER_FILE));
    if (text.kind !== 'ok') continue;
    const target = trimmed(text.value);
    if (path.basename(target) === '.git' && realOr(path.dirname(target)) === folder) {
      found.push(dir);
    }
  }
  return found;
}

export function adminTools(input: AdminInput): AdminTools {
  const { mainClone, raw, out } = input;
  const commonOf = (): Op<string, GitError> =>
    map(
      out({ args: ['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd: mainClone }),
      (printed) => realOr(trimmed(printed)),
    );
  const adminOf = (folder: string): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-admin-of')(async (ctx) => {
      const real = realOr(folder);
      const common = await ctx.use(commonOf());
      if (real === realOr(mainClone)) return common;
      const pointed = pointersTo(common, real);
      if (pointed.length === 0) return undefined;
      const printed = await ctx.use(
        raw({ args: ['rev-parse', '--path-format=absolute', '--absolute-git-dir'], cwd: folder }),
      );
      if (printed.code !== 0) return undefined;
      const own = realOr(trimmed(printed.stdout));
      return pointed.find((dir) => realOr(dir) === own);
    });
  const adminFor = (folder: string): Op<string, GitError> =>
    op<{ errors: GitError }>('git-admin-for')(async (ctx) => {
      const admin = await ctx.use(adminOf(folder));
      if (admin !== undefined) return admin;
      return ctx.fail(
        gitFailure(
          ['admin-of', folder],
          '',
          `the git folder of ${folder} is not one that the main clone lists for it`,
        ),
      );
    });
  const pinOf = (folder: string): Op<readonly string[], GitError> =>
    op<{ errors: GitError }>('git-pin-of')(async (ctx) => {
      if (realOr(folder) === realOr(mainClone)) return [];
      const admin = await ctx.use(adminFor(folder));
      return [`--git-dir=${admin}`, `--work-tree=${realOr(folder)}`];
    });
  return { adminOf, adminFor, pinOf };
}
