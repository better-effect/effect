import { join, posix } from 'node:path';
import { causeOf, op, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { isMissingPath } from '../node-support.ts';
import type { Ports } from '../ports.ts';
import { SKIPPED_DIRECTORIES } from '../project.ts';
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

function isKnownMissing(cause: unknown): boolean {
  const missing = settleSync(() => isMissingPath(cause));
  return missing.kind === 'ok' && missing.value;
}

const enterFolder = (walk: Walk, relative: string): Op<void> =>
  op('enterFolder')(async (ctx): Promise<void> => {
    const path = join(walk.root, relative);
    const real = await attempt(async () => (await walk.ports.fs.realpath?.(path)) ?? path);
    if (real.kind !== 'ok') {
      const cause = causeOf(real);
      if (!isKnownMissing(cause)) walk.unread.push({ path: relative, problem: UNRESOLVED, cause });
      return;
    }
    if (!isInside(real.value, walk.realRoot) || walk.visited.has(real.value)) return;
    walk.visited.add(real.value);
    await ctx.use(searchFolder(walk, relative));
  });

const addBench = (walk: Walk, relative: string): Op<void> =>
  op('addBench')(async (): Promise<void> => {
    const path = join(walk.root, relative);
    const real = await attempt(async () => (await walk.ports.fs.realpath?.(path)) ?? path);
    if (real.kind !== 'ok') {
      walk.unread.push({ path: relative, problem: UNRESOLVED, cause: causeOf(real) });
    } else if (isInside(real.value, walk.realRoot)) {
      walk.files.push(relative);
    }
  });

const searchFolder = (walk: Walk, relative: string): Op<void> =>
  op('searchFolder')(async (ctx): Promise<void> => {
    const listed = await attempt(async () => walk.ports.fs.list(join(walk.root, relative)));
    if (listed.kind !== 'ok') {
      const cause = causeOf(listed);
      if (relative === '') walk.unread.push({ path: '.', problem: UNLISTED, cause });
      else if (!isKnownMissing(cause))
        walk.unread.push({ path: relative, problem: UNLISTED, cause });
      return;
    }
    for (const name of [...listed.value].toSorted()) {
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
    const real = await attempt(async () => (await ports.fs.realpath?.(root)) ?? root);
    if (real.kind !== 'ok') {
      return { files, unread: [{ path: '.', problem: UNRESOLVED, cause: causeOf(real) }] };
    }
    const visited = new Set([real.value]);
    const walk: Walk = { root, realRoot: real.value, ports, files, unread, visited };
    await ctx.use(searchFolder(walk, ''));
    return { files, unread };
  });
