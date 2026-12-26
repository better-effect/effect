import { join, posix } from 'node:path';
import { causeOf, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { isMissingPath } from '../node-support.ts';
import type { Ports } from '../ports.ts';
import { SKIPPED_DIRECTORIES } from '../project.ts';

export interface UnreadFolder {
  readonly path: string;
  readonly cause: unknown;
}

export interface BenchSearch {
  readonly files: readonly string[];
  readonly unread: readonly UnreadFolder[];
}

const BENCH_FILE = Object.freeze(/\.bench\.(?:ts|mts|cts)$/);

const searchFolder = (
  root: string,
  relative: string,
  ports: Ports,
  files: string[],
  unread: UnreadFolder[],
): Op<void> =>
  op('searchFolder')(async (ctx): Promise<void> => {
    const listed = await attempt(async () => ports.fs.list(join(root, relative)));
    if (listed.kind !== 'ok') {
      const cause = causeOf(listed);
      if (relative === '') unread.push({ path: '.', cause });
      else if (!isMissingPath(cause)) unread.push({ path: relative, cause });
      return;
    }
    for (const name of [...listed.value].toSorted()) {
      if (name.startsWith('.') || SKIPPED_DIRECTORIES.has(name)) continue;
      const path = relative === '' ? name : posix.join(relative, name);
      if (BENCH_FILE.test(name)) {
        files.push(path);
      } else if (!name.includes('.')) {
        await ctx.use(searchFolder(root, path, ports, files, unread));
      }
    }
  });

export const searchBenches = (root: string, ports: Ports): Op<BenchSearch> =>
  op('searchBenches')(async (ctx): Promise<BenchSearch> => {
    const files: string[] = [];
    const unread: UnreadFolder[] = [];
    await ctx.use(searchFolder(root, '', ports, files, unread));
    return { files, unread };
  });
