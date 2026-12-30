import { join } from 'node:path';
import { op } from '@better-effect/core';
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
    const files: string[] = [];
    for (const name of SNAPSHOT_FILES) {
      if (await ctx.use(fileExists(join(cwd, name), ports))) files.push(name);
    }
    return { files, manifest };
  });
