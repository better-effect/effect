import { join } from 'node:path';
import { all, op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { Ports } from '../ports.ts';
import type { ProjectSnapshot } from './detect.ts';
import { AKAMAI_FILE, FASTLY_FILE, MONOREPO_FILES } from './detect.ts';

export const SNAPSHOT_FILES: readonly string[] = Object.freeze([
  ...MONOREPO_FILES,
  FASTLY_FILE,
  AKAMAI_FILE,
  'package.json',
]);

export const fileExists = (path: string, ports: Ports): Op<boolean> =>
  op('fileExists')(async (): Promise<boolean> => ports.fs.exists(path));

export const snapshotOf = (
  cwd: string,
  manifest: Readonly<Record<string, unknown>>,
  ports: Ports,
): Op<ProjectSnapshot> =>
  op('snapshotOf')(async (ctx): Promise<ProjectSnapshot> => {
    const present = await ctx.use(
      all(SNAPSHOT_FILES.map((name) => fileExists(join(cwd, name), ports))),
    );
    return {
      files: SNAPSHOT_FILES.filter((_, index) => present[index] === true),
      manifest,
    };
  });
