import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { listEntries, readText, realPath } from '@better-effect/tools-io';
import type { GitError } from '@better-effect/zf-model';
import { gitFailure, trimmed } from './git-call.ts';
import type { GitOut, GitRaw } from './git-call.ts';

export interface AdminTools {
  readonly commonOf: () => Op<string, GitError>;
  readonly remember: (folder: string, admin: string) => void;
  readonly forget: (folder: string) => void;
  readonly adminOf: (folder: string) => Op<string | undefined, GitError>;
  readonly adminFor: (folder: string) => Op<string, GitError>;
  readonly pinOf: (folder: string) => Op<readonly string[], GitError>;
}

export interface AdminInput {
  readonly mainClone: string;
  readonly raw: GitRaw;
  readonly out: GitOut;
  readonly now?: () => number;
}

export const WORKTREES_FOLDER = 'worktrees';
export const ADMIN_CHECK_MS = 30_000;
export const POINTER_FILE = 'gitdir';

function realOr(target: string): string {
  const real = realPath(target);
  return real.kind === 'ok' ? real.value : path.resolve(target);
}

interface Pointer {
  readonly dir: string;
  readonly folder: string;
}

function pointersIn(common: string): readonly Pointer[] {
  const root = path.join(common, WORKTREES_FOLDER);
  const listed = listEntries(root);
  if (listed.kind !== 'ok') return [];
  const found: Pointer[] = [];
  for (const entry of listed.value) {
    if (entry.kind !== 'directory') continue;
    const dir = path.join(root, entry.name);
    const text = readText(path.join(dir, POINTER_FILE));
    if (text.kind !== 'ok') continue;
    const target = trimmed(text.value);
    const named = path.resolve(dir, target);
    if (path.basename(named) === '.git') found.push({ dir, folder: path.dirname(named) });
  }
  return found;
}

function pointersTo(common: string, folder: string): readonly string[] {
  return pointersIn(common)
    .filter((pointer) => realOr(pointer.folder) === folder)
    .map((pointer) => pointer.dir);
}

export function listedAdminsOf(common: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  const twice = new Set<string>();
  for (const { dir, folder } of pointersIn(common)) {
    if (found.has(folder)) twice.add(folder);
    found.set(folder, dir);
  }
  for (const folder of twice) found.delete(folder);
  return found;
}

export function listedAdminOf(common: string, folder: string): string | undefined {
  const pointed = pointersTo(common, realOr(folder));
  return pointed.length === 1 ? pointed[0] : undefined;
}

export function adminTools(input: AdminInput): AdminTools {
  const { mainClone, raw, out } = input;
  const known = new Map<string, string>();
  const checked = new Map<
    string,
    { readonly admin: string; readonly at: number; readonly pointer: string }
  >();
  const pointerOf = (real: string): string | undefined => {
    const text = readText(path.join(real, '.git'));
    return text.kind === 'ok' ? text.value : undefined;
  };
  const recentOf = (real: string): string | undefined => {
    const recent = checked.get(real);
    if (recent === undefined || now() - recent.at >= ADMIN_CHECK_MS) return undefined;
    return pointerOf(real) === recent.pointer ? recent.admin : undefined;
  };
  const now = input.now ?? Date.now;
  const cached: { common: string | undefined } = { common: undefined };
  const commonOf = (): Op<string, GitError> =>
    op<{ errors: GitError }>('git-common-of')(async (ctx) => {
      if (cached.common !== undefined) return cached.common;
      const printed = await ctx.use(
        out({ args: ['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd: mainClone }),
      );
      cached.common = realOr(trimmed(printed));
      return cached.common;
    });
  const adminOf = (folder: string): Op<string | undefined, GitError> =>
    op<{ errors: GitError }>('git-admin-of')(async (ctx) => {
      const real = realOr(folder);
      const remembered = known.get(real);
      if (remembered !== undefined) return remembered;
      const recent = recentOf(real);
      if (recent !== undefined) return recent;
      const common = await ctx.use(commonOf());
      if (real === realOr(mainClone)) return common;
      const pointed = pointersTo(common, real);
      if (pointed.length === 0) return undefined;
      const printed = await ctx.use(
        raw({ args: ['rev-parse', '--path-format=absolute', '--absolute-git-dir'], cwd: folder }),
      );
      if (printed.code !== 0) return undefined;
      const own = realOr(trimmed(printed.stdout));
      const admin = pointed.find((dir) => realOr(dir) === own);
      const pointer = pointerOf(real);
      if (admin !== undefined && pointer !== undefined) {
        checked.set(real, { admin, at: now(), pointer });
      }
      return admin;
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
      const admin = await ctx.use(adminFor(folder));
      return [`--git-dir=${admin}`, `--work-tree=${realOr(folder)}`];
    });
  return {
    commonOf,
    remember: (folder, admin) => {
      known.set(realOr(folder), admin);
    },
    forget: (folder) => {
      checked.delete(realOr(folder));
      known.delete(realOr(folder));
    },
    adminOf,
    adminFor,
    pinOf,
  };
}
