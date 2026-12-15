import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { attempt } from '../airlocks/attempt.ts';
import type { DepSource, UsedImport } from '../deps.ts';
import type { Ports } from '../ports.ts';
import type { UpgradeOptions } from '../upgrade.ts';

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

async function readOr(ports: Ports, path: string, fallback: string): Promise<string> {
  const read = await attempt(async () => ports.fs.readText(path));
  return read.kind === 'ok' ? read.value : fallback;
}

export const usedImports: (
  cwd: string,
  files: readonly string[],
  ports: Ports,
) => Op<readonly UsedImport[]> = notImplemented;

export async function hashes(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<ReadonlyMap<string, string>> {
  const found = new Map<string, string>();
  for (const file of files) found.set(file, sha256(await readOr(ports, join(cwd, file), '')));
  return found;
}

export async function depSource(options: UpgradeOptions, ports: Ports): Promise<DepSource> {
  if (options.depsFrom === undefined) return { kind: 'registry' };
  const dir = resolve(options.cwd, options.depsFrom);
  const listed = await attempt(async () => ports.fs.list(dir));
  const names = listed.kind === 'ok' ? listed.value : [];
  return { kind: 'tarballs', dir, files: names.filter((name) => name.endsWith('.tgz')) };
}
