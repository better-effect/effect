import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import ts from 'typescript';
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

const TEST_FILE = Object.freeze(
  /(?:\.(?:test|spec)\.[cm]?[jt]sx?$)|(?:(?:^|\/)(?:test|tests|__tests__|__mocks__)\/)|(?:(?:^|\/)(?:vitest|jest|rstest)\.(?:setup|config)(?:\.[\w-]+)*\.[cm]?[jt]s$)|(?:(?:^|\/)test-setup\.[cm]?[jt]s$)/,
);
const TRACKED_SPECIFIER = Object.freeze(/^(?:@better-effect\/|zod(?:\/|$))/);

export async function usedImports(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<readonly UsedImport[]> {
  const production = new Map<string, boolean>();
  for (const file of files) {
    const text = await readOr(ports, join(cwd, file), '');
    for (const { fileName: specifier } of ts.preProcessFile(text, true, true).importedFiles) {
      if (!TRACKED_SPECIFIER.test(specifier)) continue;
      production.set(specifier, (production.get(specifier) ?? false) || !TEST_FILE.test(file));
    }
  }
  return [...production].map(([specifier, isProduction]) => ({
    specifier,
    production: isProduction,
  }));
}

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
