import { join, posix } from 'node:path';
import { attempt } from '../airlocks/attempt.ts';
import type { FixContext } from './fix.ts';

export const HELPER_FILE = 'classifying-airlock.ts';

export const HELPER_PATH: string = `test/support/${HELPER_FILE}`;

export const SPEC_CONFIG = 'tsconfig.spec.json';

export const KERNEL_DIRECTORY = 'kernel';

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function referencesKernel(context: FixContext, directory: string): Promise<boolean> {
  const config = await context.read(posix.join(directory, SPEC_CONFIG));
  if (config === undefined) return false;
  const read = await attempt((): unknown => JSON.parse(config));
  const parsed: unknown = read.ok ? read.value : undefined;
  const references = isRecord(parsed) ? parsed['references'] : undefined;
  if (!Array.isArray(references)) return false;
  const kernel = posix.join(posix.dirname(directory), KERNEL_DIRECTORY);
  return references.some((entry: unknown) => {
    const path = isRecord(entry) ? entry['path'] : undefined;
    if (typeof path !== 'string') return false;
    const target = posix.normalize(posix.join(directory, path));
    return target === kernel || target === posix.join(kernel, SPEC_CONFIG);
  });
}

async function packageDirectoryOf(context: FixContext, file: string): Promise<string | undefined> {
  for (let directory = posix.dirname(file); ; directory = posix.dirname(directory)) {
    if (await context.ports.fs.exists(join(context.cwd, directory, SPEC_CONFIG))) return directory;
    if (directory === '.' || directory === '') return undefined;
  }
}

export async function helperFor(context: FixContext, file: string): Promise<string | undefined> {
  const directory = await packageDirectoryOf(context, file);
  if (directory === undefined) return undefined;
  const own = posix.join(directory, HELPER_PATH);
  if (await context.ports.fs.exists(join(context.cwd, own))) return own;
  if (!(await referencesKernel(context, directory))) return undefined;
  const sibling = posix.join(posix.dirname(directory), KERNEL_DIRECTORY, HELPER_PATH);
  return (await context.ports.fs.exists(join(context.cwd, sibling))) ? sibling : undefined;
}

export function importPathOf(file: string, helper: string): string {
  const path = posix.relative(posix.dirname(file), helper);
  return path.startsWith('.') ? path : `./${path}`;
}
