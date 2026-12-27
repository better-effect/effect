import { join, posix, relative, sep } from 'node:path';
import { settleSync } from '@better-effect/core';
import { AIRLOCK_RULE, listedCompanions, repositoryRoot } from './fix-agent-companions.ts';
import type { FixContext } from './fix.ts';
import { isRecord } from '@better-effect/kernel/guards';

export const HELPER_FILE = 'classifying-airlock.ts';

export const HELPER_PATH = `test/support/${HELPER_FILE}`;

export const SPEC_CONFIG = 'tsconfig.spec.json';

async function references(
  context: FixContext,
  directory: string,
  target: string,
): Promise<boolean> {
  const config = await context.read(posix.join(directory, SPEC_CONFIG));
  if (config === undefined) return false;
  const read = settleSync((): unknown => JSON.parse(config));
  const parsed: unknown = read.kind === 'ok' ? read.value : undefined;
  const listed = isRecord(parsed) ? parsed['references'] : undefined;
  if (!Array.isArray(listed)) return false;
  return listed.some((entry: unknown) => {
    const path = isRecord(entry) ? entry['path'] : undefined;
    if (typeof path !== 'string') return false;
    const resolved = posix.normalize(posix.join(directory, path));
    return resolved === target || resolved === posix.join(target, SPEC_CONFIG);
  });
}

async function packageDirectoryOf(context: FixContext, file: string): Promise<string | undefined> {
  for (let directory = posix.dirname(file); ; directory = posix.dirname(directory)) {
    if (await context.ports.fs.exists(join(context.cwd, directory, SPEC_CONFIG))) return directory;
    if (directory === '.' || directory === '') return undefined;
  }
}

export async function sharedHelpers(context: FixContext): Promise<readonly string[]> {
  const root = await repositoryRoot(context.cwd, context.ports);
  const listed = await listedCompanions(root, context.ports);
  const paths: unknown = isRecord(listed) ? listed[AIRLOCK_RULE] : undefined;
  if (!Array.isArray(paths)) return [];
  return paths
    .filter((path): path is string => typeof path === 'string')
    .filter((path) => path.endsWith(`/${HELPER_PATH}`))
    .map((path) => relative(context.cwd, join(root, path)).split(sep).join('/'))
    .filter((path) => !path.startsWith('../'));
}

export async function helperFor(context: FixContext, file: string): Promise<string | undefined> {
  const directory = await packageDirectoryOf(context, file);
  if (directory === undefined) return undefined;
  const own = posix.join(directory, HELPER_PATH);
  if (await context.ports.fs.exists(join(context.cwd, own))) return own;
  for (const helper of await sharedHelpers(context)) {
    const owner = helper.slice(0, -(HELPER_PATH.length + 1));
    const usable =
      (await references(context, directory, owner)) &&
      (await context.ports.fs.exists(join(context.cwd, helper)));
    if (usable) return helper;
  }
  return undefined;
}

export function importPathOf(file: string, helper: string): string {
  const path = posix.relative(posix.dirname(file), helper);
  return path.startsWith('.') ? path : `./${path}`;
}

const MANIFEST = 'package.json';

const TOP_FOLDERS: ReadonlySet<string> = new Set(['.', '', '/']);

export async function owningPackageOf(
  context: FixContext,
  file: string,
): Promise<string | undefined> {
  for (let directory = posix.dirname(file); ; directory = posix.dirname(directory)) {
    const text = await context.read(posix.join(directory, MANIFEST));
    if (text !== undefined) {
      const read = settleSync((): unknown => JSON.parse(text));
      const name = read.kind === 'ok' && isRecord(read.value) ? read.value['name'] : undefined;
      return typeof name === 'string' ? name : undefined;
    }
    if (TOP_FOLDERS.has(directory)) return undefined;
  }
}
