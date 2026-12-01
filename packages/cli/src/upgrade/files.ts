import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import type { DepSource, UsedImport } from '../deps.ts';
import type { Ports } from '../ports.ts';
import type { UpgradeOptions } from '../upgrade.ts';

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

async function readOr(ports: Ports, path: string, fallback: string): Promise<string> {
  try {
    return await ports.fs.readText(path);
  } catch {
    return fallback;
  }
}

const TEST_FILE = /(?:\.(?:test|spec)\.[cm]?[jt]sx?$)|(?:(?:^|\/)(?:test|tests|__tests__)\/)/;
const TRACKED_IMPORT =
  /(?:from|import|require)\s*\(?\s*['"]((?:@better-effect\/|zod(?=['"/]))[^'"]*)['"]/g;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const LINE_COMMENT = /(?<![:'"\\])\/\/[^\n]*/g;

/** Source text without block and line comments, so a quoted package name in a comment is not an import. */
function withoutComments(text: string): string {
  return text.replace(BLOCK_COMMENT, '').replace(LINE_COMMENT, '');
}

/** Every `@better-effect/*` and `zod` specifier (import, export-from or `require`) in the given files, comments ignored; `production` is false when only test files use it. */
export async function usedImports(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<readonly UsedImport[]> {
  const production = new Map<string, boolean>();
  for (const file of files) {
    const text = await readOr(ports, join(cwd, file), '');
    for (const match of withoutComments(text).matchAll(TRACKED_IMPORT)) {
      const specifier = match[1];
      if (specifier === undefined) continue;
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
  const names = await ports.fs.list(dir).catch(() => [] as readonly string[]);
  return { kind: 'tarballs', dir, files: names.filter((name) => name.endsWith('.tgz')) };
}
