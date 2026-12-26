import { recover } from '@better-effect/core';
import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { isManifest } from './ahead-text.ts';
import { LOCKFILE } from './lockfile-repair.ts';

export const INSTALL_STAMP_FILE = 'install-stamp';
export const INSTALLED_LOCK = 'node_modules/.pnpm/lock.yaml';
const PACKAGE_FILE = 'package.json';
const UNTRACKED_MARK = '??';
const RENAME_ARROW = ' -> ';
const PATH_AT = 3;
const DOCUMENT_BREAK = '\n---\n';
const NEUTRAL_KEYS: readonly string[] = Object.freeze([
  'description',
  'exports',
  'files',
  'keywords',
  'nx',
]);
const INSTALL_SCRIPTS: readonly string[] = Object.freeze([
  'preinstall',
  'install',
  'postinstall',
  'preprepare',
  'prepare',
  'postprepare',
]);

type InstallGit = Pick<
  GitPort,
  'changedFiles' | 'head' | 'readGitFile' | 'showFile' | 'status' | 'writeGitFile'
>;
export type PrepareGit = Pick<GitPort, 'status'> & Partial<InstallGit>;

export interface InstallPlace {
  readonly git: PrepareGit | undefined;
  readonly files: Pick<RunFiles, 'readText'>;
  readonly worktree: string;
}

function isWhole(git: PrepareGit | undefined): git is InstallGit {
  return (
    git?.changedFiles !== undefined &&
    git.head !== undefined &&
    git.readGitFile !== undefined &&
    git.showFile !== undefined &&
    git.writeGitFile !== undefined
  );
}

function textAt(place: InstallPlace, path: string): Op<string | undefined> {
  return recover(place.files.readText(`${place.worktree}/${path}`), {
    StateError: (): undefined => undefined,
  });
}

function lastDocument(text: string): string {
  return (text.split(DOCUMENT_BREAK).at(-1) ?? '').trim();
}

export function sameLock(wanted: string | undefined, installed: string | undefined): boolean {
  if (wanted === undefined || installed === undefined) return false;
  const lock = lastDocument(wanted);
  return lock !== '' && lock === lastDocument(installed);
}

function linkedPart(text: string | undefined): string | undefined {
  const parsed = settleSync((): unknown => JSON.parse(text ?? ''));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { scripts, ...rest } = parsed.value;
  const kept = Object.entries(rest).filter(([key]) => !NEUTRAL_KEYS.includes(key));
  const hooks = Object.entries(isRecord(scripts) ? scripts : {}).filter(([key]) =>
    INSTALL_SCRIPTS.includes(key),
  );
  return JSON.stringify([kept, hooks]);
}

export function sameLinks(before: string | undefined, after: string | undefined): boolean {
  const linked = linkedPart(before);
  return linked !== undefined && linked === linkedPart(after);
}

function dirtyManifests(status: readonly string[]): readonly string[] | undefined {
  const paths: string[] = [];
  for (const line of status) {
    const path = line.slice(PATH_AT);
    const hidesFiles = line.startsWith(UNTRACKED_MARK) && path.endsWith('/');
    if (hidesFiles || path.includes(RENAME_ARROW)) return undefined;
    if (isManifest(path)) paths.push(path);
  }
  return paths;
}

function manifestsSince(
  git: InstallGit,
  worktree: string,
  sha: string,
): Op<readonly string[] | undefined> {
  return op('install-manifests-since')(async (ctx) => {
    const head = await ctx.use(attemptGit(git.head(worktree)));
    const status = await ctx.use(attemptGit(git.status(worktree)));
    if (!head.ok || !status.ok) return undefined;
    const dirty = dirtyManifests(status.value);
    if (dirty === undefined || head.value === sha) return dirty;
    const changed = await ctx.use(attemptGit(git.changedFiles(sha, head.value, [])));
    if (!changed.ok) return undefined;
    return [...new Set([...changed.value.filter(isManifest), ...dirty])];
  });
}

function linksKept(
  place: InstallPlace,
  input: { readonly git: InstallGit; readonly sha: string; readonly path: string },
): Op<boolean> {
  const { git, sha, path } = input;
  return op('install-links-kept')(async (ctx) => {
    if (path !== PACKAGE_FILE && !path.endsWith(`/${PACKAGE_FILE}`)) return false;
    const before = await ctx.use(attemptGit(git.showFile(sha, path)));
    return before.ok && sameLinks(before.value, await ctx.use(textAt(place, path)));
  });
}

export function installMatches(place: InstallPlace): Op<boolean> {
  const { git, worktree } = place;
  return op('install-matches')(async (ctx) => {
    if (!isWhole(git)) return false;
    const stamp = await ctx.use(attemptGit(git.readGitFile(worktree, INSTALL_STAMP_FILE)));
    const sha = stamp.ok ? (stamp.value ?? '').trim() : '';
    if (sha === '') return false;
    const manifests = await ctx.use(manifestsSince(git, worktree, sha));
    if (manifests === undefined) return false;
    for (const path of manifests) {
      if (!(await ctx.use(linksKept(place, { git, sha, path })))) return false;
    }
    const wanted = await ctx.use(textAt(place, LOCKFILE));
    return sameLock(wanted, await ctx.use(textAt(place, INSTALLED_LOCK)));
  });
}

export function clearInstall(place: InstallPlace): Op<boolean> {
  const { git, worktree } = place;
  return op('install-clear-stamp')(async (ctx) => {
    if (!isWhole(git)) return false;
    const cleared = await ctx.use(attemptGit(git.writeGitFile(worktree, INSTALL_STAMP_FILE, '')));
    return cleared.ok;
  });
}

export function stampInstall(place: InstallPlace): Op<boolean> {
  const { git, worktree } = place;
  return op('install-write-stamp')(async (ctx) => {
    if (!isWhole(git)) return false;
    const head = await ctx.use(attemptGit(git.head(worktree)));
    if (!head.ok || head.value === '') return false;
    const written = await ctx.use(
      attemptGit(git.writeGitFile(worktree, INSTALL_STAMP_FILE, `${head.value}\n`)),
    );
    return written.ok;
  });
}
