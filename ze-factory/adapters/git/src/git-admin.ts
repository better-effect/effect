import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { listEntries, pathExists, readText, realPath } from '@better-effect/tools-io';
import type { GitError } from '@better-effect/zf-model';
import { gitFailure, trimmed } from './git-call.ts';
import type { GitOut } from './git-call.ts';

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
  readonly out: GitOut;
}

export const WORKTREES_FOLDER = 'worktrees';
export const POINTER_FILE = 'gitdir';
const OWN_FOLDER = Object.freeze(/^gitdir: (.+)$/su);
const ADMIN_FILES: readonly string[] = Object.freeze(['HEAD', 'commondir']);

function realOr(target: string): string {
  const real = realPath(target);
  return real.kind === 'ok' ? real.value : path.resolve(target);
}

interface Pointer {
  readonly dir: string;
  readonly folder: string;
}

function pointerIn(dir: string): Pointer | undefined {
  const text = readText(path.join(dir, POINTER_FILE));
  if (text.kind !== 'ok') return undefined;
  const named = path.resolve(dir, trimmed(text.value));
  return path.basename(named) === '.git' ? { dir, folder: path.dirname(named) } : undefined;
}

function pointersIn(common: string): readonly Pointer[] {
  const root = path.join(common, WORKTREES_FOLDER);
  const listed = listEntries(root);
  if (listed.kind !== 'ok') return [];
  return listed.value
    .filter((entry) => entry.kind === 'directory')
    .flatMap((entry) => pointerIn(path.join(root, entry.name)) ?? []);
}

function pointsTo(dir: string, folder: string): boolean {
  const pointer = pointerIn(dir);
  return pointer !== undefined && realOr(pointer.folder) === folder;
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

function hasFile(file: string): boolean {
  const found = pathExists(file);
  return found.kind === 'ok' && found.value;
}

function ownAdminOf(common: string, folder: string): string | undefined {
  const text = readText(path.join(folder, '.git'));
  const named = text.kind === 'ok' ? OWN_FOLDER.exec(text.value.trimEnd())?.[1] : undefined;
  if (named === undefined) return undefined;
  const own = realOr(path.resolve(folder, named));
  if (path.dirname(own) !== realOr(path.join(common, WORKTREES_FOLDER))) return undefined;
  const isWhole = ADMIN_FILES.every((name) => hasFile(path.join(own, name)));
  return isWhole && pointsTo(own, folder) ? own : undefined;
}

export function listedAdminOf(common: string, folder: string): string | undefined {
  const pointed = pointersTo(common, realOr(folder));
  return pointed.length === 1 ? pointed[0] : undefined;
}

export function adminTools(input: AdminInput): AdminTools {
  const { mainClone, out } = input;
  const known = new Map<string, string>();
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
      const common = await ctx.use(commonOf());
      return real === realOr(mainClone) ? common : ownAdminOf(common, real);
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
      known.delete(realOr(folder));
    },
    adminOf,
    adminFor,
    pinOf,
  };
}
