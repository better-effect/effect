import { dirname, join, posix, relative as relativePath, sep } from 'node:path';
import { causeOf, op, panic, settle, settleSync } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { errorCode } from '@better-effect/kernel/guards';
import { isMissingPath, isNotDirectory } from '../node-support.ts';
import type { Ports } from '../ports.ts';
import { SKIPPED_DIRECTORIES, textReadOf } from '../project.ts';
import { isInside } from '../upgrade/guarded-ports.ts';

export interface UnreadPath {
  readonly path: string;
  readonly problem: string;
  readonly cause: unknown;
}

export interface BenchSearch {
  readonly files: readonly string[];
  readonly unread: readonly UnreadPath[];
}

interface Walk {
  readonly root: string;
  readonly realRoot: string;
  readonly ports: Ports;
  readonly files: string[];
  readonly unread: UnreadPath[];
  readonly visited: Set<string>;
}

const BENCH_FILE = Object.freeze(/\.bench\.(?:ts|mts|cts)$/);
const UNLISTED = 'the folder cannot be listed';
const UNRESOLVED = 'the path cannot be resolved';
const UNREADABLE = 'the file cannot be read';

export const settledRealPath = (ports: Ports, path: string): Op<Result<string, never>> =>
  settle(op('realPathOfBench')(async () => (await ports.fs.realpath?.(path)) ?? path));

interface Listing {
  readonly names: readonly string[] | undefined;
  readonly cause: unknown;
}

const listingOf = (walk: Walk, relative: string): Op<Listing> =>
  op('listingOf')(async (ctx): Promise<Listing> => {
    const entries = await ctx.use(
      settle(op('listBenchFolder')(async () => walk.ports.fs.list(join(walk.root, relative)))),
    );
    if (entries.kind === 'aborted') return panic(entries.reason);
    return entries.kind === 'ok'
      ? { names: entries.value, cause: undefined }
      : { names: undefined, cause: causeOf(entries) };
  });

function holds(check: () => boolean): boolean {
  const checked = settleSync(check);
  return checked.kind === 'ok' && checked.value;
}

const isKnownMissing = (cause: unknown): boolean => holds(() => isMissingPath(cause));

const isSkippedFolder = (name: string): boolean =>
  name.includes('.') || SKIPPED_DIRECTORIES.has(name);

function isInSkippedFolder(realRoot: string, realFolder: string): boolean {
  const within = relativePath(realRoot, realFolder);
  return within !== '' && within.split(sep).some(isSkippedFolder);
}

const realPathIn = (
  walk: Walk,
  relative: string,
  isSilent: (cause: unknown) => boolean,
): Op<string | undefined> =>
  op('realPathIn')(async (ctx): Promise<string | undefined> => {
    const resolved = await ctx.use(settledRealPath(walk.ports, join(walk.root, relative)));
    if (resolved.kind === 'aborted') return panic(resolved.reason);
    if (resolved.kind === 'ok') return resolved.value;
    const cause = causeOf(resolved);
    if (!isSilent(cause)) walk.unread.push({ path: relative, problem: UNRESOLVED, cause });
    return undefined;
  });

const enterFolder = (walk: Walk, relative: string): Op<void> =>
  op('enterFolder')(async (ctx): Promise<void> => {
    const real = await ctx.use(realPathIn(walk, relative, isKnownMissing));
    if (real === undefined || !isInside(real, walk.realRoot) || walk.visited.has(real)) return;
    if (isInSkippedFolder(walk.realRoot, real)) return;
    walk.visited.add(real);
    const ownPath = relativePath(walk.realRoot, real).split(sep).join(posix.sep);
    await ctx.use(searchFolder(walk, ownPath));
  });

const addListedFile = (walk: Walk, relative: string): Op<void> =>
  op('addListedFile')(async (ctx): Promise<void> => {
    const { text, cause } = await ctx.use(textReadOf(walk.ports, join(walk.root, relative)));
    if (text !== undefined) {
      walk.files.push(relative);
      return;
    }
    if (!holds(() => errorCode(cause) === 'EISDIR')) {
      walk.unread.push({ path: relative, problem: UNREADABLE, cause });
    }
  });

const addFile = (walk: Walk, relative: string): Op<void> =>
  op('addFile')(async (ctx): Promise<void> => {
    const listing = await ctx.use(listingOf(walk, relative));
    const { cause } = listing;
    if (listing.names !== undefined) {
      if (listing.names.length === 0) await ctx.use(addListedFile(walk, relative));
      return;
    }
    if (holds(() => isNotDirectory(cause))) walk.files.push(relative);
    else if (!isKnownMissing(cause)) walk.unread.push({ path: relative, problem: UNLISTED, cause });
  });

const addBench = (walk: Walk, relative: string): Op<void> =>
  op('addBench')(async (ctx): Promise<void> => {
    const target = await ctx.use(realPathIn(walk, relative, () => false));
    if (target === undefined || !isInside(target, walk.realRoot)) return;
    if (isInSkippedFolder(walk.realRoot, dirname(target))) return;
    await ctx.use(addFile(walk, relative));
  });

function noteUnlisted(walk: Walk, relative: string, cause: unknown): void {
  if (relative === '') walk.unread.push({ path: '.', problem: UNLISTED, cause });
  else if (!isKnownMissing(cause)) walk.unread.push({ path: relative, problem: UNLISTED, cause });
}

const searchFolder = (walk: Walk, relative: string): Op<void> =>
  op('searchFolder')(async (ctx): Promise<void> => {
    const { names, cause } = await ctx.use(listingOf(walk, relative));
    if (names === undefined) {
      noteUnlisted(walk, relative, cause);
      return;
    }
    for (const name of [...names].toSorted()) {
      if (name.startsWith('.') || SKIPPED_DIRECTORIES.has(name)) continue;
      const path = relative === '' ? name : posix.join(relative, name);
      if (BENCH_FILE.test(name)) {
        await ctx.use(addBench(walk, path));
      } else if (!name.includes('.')) {
        await ctx.use(enterFolder(walk, path));
      }
    }
  });

export const searchBenches = (root: string, ports: Ports): Op<BenchSearch> =>
  op('searchBenches')(async (ctx): Promise<BenchSearch> => {
    const files: string[] = [];
    const unread: UnreadPath[] = [];
    const real = await ctx.use(settledRealPath(ports, root));
    if (real.kind === 'aborted') return panic(real.reason);
    if (real.kind !== 'ok') {
      return { files, unread: [{ path: '.', problem: UNRESOLVED, cause: causeOf(real) }] };
    }
    const visited = new Set([real.value]);
    const walk: Walk = { root, realRoot: real.value, ports, files, unread, visited };
    await ctx.use(searchFolder(walk, ''));
    return { files, unread };
  });
