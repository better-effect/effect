import { basename, extname, join } from 'node:path';
import type { Ports } from '../ports.ts';
import { configEntries } from './bundle.ts';
import type { EntryMap } from './bundle.ts';
import { BenchError } from './types.ts';

/** Conventional source files, tried in this order when nothing else names the entry. */
export const CONVENTIONAL_ENTRIES: readonly string[] = [
  'src/index.ts',
  'src/app.ts',
  'src/main.ts',
  'src/lambda.ts',
  'src/handler.ts',
  'src/server.ts',
  'index.ts',
];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function missing(message: string): BenchError {
  return new BenchError('entry/missing', 2, message);
}

function named(source: string): EntryMap {
  return { [basename(source, extname(source))]: source };
}

/** The built file a `package.json` export value names: a string, or the first string of `import`/`default`/`require`. */
function exportTarget(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!isRecord(value)) return undefined;
  for (const key of ['import', 'default', 'require']) {
    const found = exportTarget(value[key]);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Built files named by `exports["."]`, `module` and `main`, in that order. */
function manifestTargets(manifest: unknown): readonly string[] {
  if (!isRecord(manifest)) return [];
  const exported = manifest['exports'];
  const root = isRecord(exported) && '.' in exported ? exported['.'] : exported;
  const found = [exportTarget(root), manifest['module'], manifest['main']];
  return found.filter((value): value is string => typeof value === 'string' && value !== '');
}

async function manifestEntry(dir: string, ports: Ports): Promise<EntryMap | undefined> {
  let manifest: unknown;
  try {
    manifest = JSON.parse(await ports.fs.readText(join(dir, 'package.json')));
  } catch {
    return undefined;
  }
  for (const target of manifestTargets(manifest)) {
    const source = `src/${basename(target, extname(target))}.ts`;
    if (await ports.fs.exists(join(dir, source))) return named(source);
  }
  return undefined;
}

/**
 * Entry of the project in `dir`, as a map of entry name to source path. Order: the `--entry` flag (the file must exist), the rslib config `source.entry`, `package.json` `exports["."]`/`module`/`main` mapped to `src/<name>.ts`, then {@link CONVENTIONAL_ENTRIES}. Nothing found rejects with a `BenchError` coded `entry/missing` (exit 2) that names `--entry`.
 */
export async function resolveBenchEntries(
  dir: string,
  flag: string | undefined,
  ports: Ports,
): Promise<EntryMap> {
  if (flag !== undefined) {
    if (await ports.fs.exists(join(dir, flag))) return named(flag);
    throw missing(`--entry ${flag}: no such file in ${dir}`);
  }
  const fromConfig = await configEntries({ path: dir, gitSha: '' }, ports);
  if (fromConfig !== undefined) return fromConfig;
  const fromManifest = await manifestEntry(dir, ports);
  if (fromManifest !== undefined) return fromManifest;
  for (const source of CONVENTIONAL_ENTRIES) {
    if (await ports.fs.exists(join(dir, source))) return named(source);
  }
  throw missing(
    `no entry found to bundle (tried the rslib config, package.json exports/module/main, ${CONVENTIONAL_ENTRIES.join(', ')}); name it with --entry <path>`,
  );
}
