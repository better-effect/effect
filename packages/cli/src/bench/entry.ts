import { causeOf, panic } from '@better-effect/core';
import { basename, extname, join } from 'node:path';
import { attempt } from '../airlocks/attempt.ts';
import { UNKNOWN_CODE } from '../check/fix-agent-scope.ts';
import type { Ports } from '../ports.ts';
import { configEntries } from './bundle.ts';
import type { EntryMap } from './bundle.ts';
import { BenchError } from './types.ts';
import { errorCode, isRecord } from '@better-effect/kernel/guards';

export const CONVENTIONAL_ENTRIES: readonly string[] = Object.freeze([
  'src/index.ts',
  'src/app.ts',
  'src/main.ts',
  'src/lambda.ts',
  'src/handler.ts',
  'src/server.ts',
  'index.ts',
]);

function missing(message: string): BenchError {
  return new BenchError('entry/missing', 2, message);
}

function named(source: string): EntryMap {
  return { [basename(source, extname(source))]: source };
}

function exportTarget(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (!isRecord(value)) return undefined;
  for (const key of ['import', 'default', 'require']) {
    const found = exportTarget(value[key]);
    if (found !== undefined) return found;
  }
  return undefined;
}

function manifestTargets(manifest: unknown): readonly string[] {
  if (!isRecord(manifest)) return [];
  const exported = manifest['exports'];
  const root = isRecord(exported) && '.' in exported ? exported['.'] : exported;
  const found = [exportTarget(root), manifest['module'], manifest['main']];
  return found.filter((value): value is string => typeof value === 'string' && value !== '');
}

async function manifestEntry(dir: string, ports: Ports): Promise<EntryMap | undefined> {
  const manifest = await attempt(async (): Promise<unknown> =>
    JSON.parse(await ports.fs.readText(join(dir, 'package.json'))),
  );
  if (manifest.kind !== 'ok') return undefined;
  for (const target of manifestTargets(manifest.value)) {
    const source = `src/${basename(target, extname(target))}.ts`;
    if (await ports.fs.exists(join(dir, source))) return named(source);
  }
  return undefined;
}

export async function resolveBenchEntries(
  dir: string,
  flag: string | undefined,
  ports: Ports,
): Promise<EntryMap> {
  if (flag !== undefined) {
    const probed = await attempt(async () => ports.fs.exists(join(dir, flag)));
    if (probed.kind !== 'ok') {
      const code = errorCode(causeOf(probed)) ?? UNKNOWN_CODE;
      return panic(missing(`--entry ${flag}: cannot be read in ${dir} (${code})`));
    }
    if (probed.value) return named(flag);
    return panic(missing(`--entry ${flag}: no such file in ${dir}`));
  }
  const fromConfig = await configEntries({ path: dir, gitSha: '' }, ports);
  if (fromConfig !== undefined) return fromConfig;
  const fromManifest = await manifestEntry(dir, ports);
  if (fromManifest !== undefined) return fromManifest;
  for (const source of CONVENTIONAL_ENTRIES) {
    if (await ports.fs.exists(join(dir, source))) return named(source);
  }
  return panic(
    missing(
      `no entry found to bundle (tried the rslib config, package.json exports/module/main, ${CONVENTIONAL_ENTRIES.join(', ')}); name it with --entry <path>`,
    ),
  );
}
