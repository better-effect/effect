import { op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { attempt } from '../airlocks/attempt.ts';
import type { Ports } from '../ports.ts';
import { BenchError } from './types.ts';
import type { Worktree } from './types.ts';
import { isRecord } from '@better-effect/kernel/guards';

export type EntryMap = Readonly<Record<string, string>>;

export interface BundleSize {
  readonly raw: number;
  readonly rawGzip: number;
  readonly min: number;
  readonly minGzip: number;
  readonly minBrotli: number;
}

export type BundleSizes = Readonly<Record<string, BundleSize>>;

export const GZIP_LEVEL = 9;

export const BROTLI_QUALITY = 11;

const CONFIG_NAMES: readonly string[] = Object.freeze([
  'rslib.config.ts',
  'rslib.config.mts',
  'rslib.config.js',
  'rslib.config.mjs',
]);

const DIST = 'dist';

const GENERATED_CONFIG = 'rslib.be-bench.config.ts';

const MINIFY_CONFIG = 'rslib.be-minify.config.ts';

const OUTPUT_EXTENSIONS: readonly string[] = Object.freeze(['.js', '.mjs', '.cjs']);

export function ownRslibScript(): string {
  const manifest = createRequire(import.meta.url).resolve('@rslib/core/package.json');
  return join(dirname(manifest), 'bin', 'rslib.js');
}

export function gzipSize(bytes: Uint8Array): number {
  return gzipSync(bytes, { level: GZIP_LEVEL }).length;
}

export function brotliSize(bytes: Uint8Array): number {
  return brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } })
    .length;
}

async function findConfig(side: Worktree, ports: Ports): Promise<string | undefined> {
  for (const name of CONFIG_NAMES) {
    if (await ports.fs.exists(join(side.path, name))) return name;
  }
  return undefined;
}

const entriesOfConfig = (path: string) =>
  op('entriesOfConfig')(async (ctx): Promise<EntryMap | undefined> => {
    const imported = await attempt(
      async (): Promise<unknown> =>
        await import(`${pathToFileURL(path).href}?t=${String(ctx.now())}`),
    );
    if (imported.kind !== 'ok') return undefined;
    const config = isRecord(imported.value) ? imported.value['default'] : undefined;
    const source = isRecord(config) ? config['source'] : undefined;
    const entry = isRecord(source) ? source['entry'] : undefined;
    if (!isRecord(entry)) return undefined;
    const found: Record<string, string> = {};
    for (const [name, value] of Object.entries(entry)) {
      const first: unknown = Array.isArray(value) ? value[0] : value;
      if (typeof first === 'string') found[name] = first;
    }
    return Object.keys(found).length > 0 ? found : undefined;
  });

export const configEntries = (side: Worktree, ports: Ports): Op<EntryMap | undefined> =>
  op('configEntries')(async (ctx): Promise<EntryMap | undefined> => {
    const config = await findConfig(side, ports);
    return config === undefined
      ? undefined
      : await ctx.use(entriesOfConfig(join(side.path, config)));
  });

export const readEntries = (side: Worktree, ports: Ports): Op<EntryMap> =>
  op('readEntries')(async (ctx): Promise<EntryMap> => {
    const config = await findConfig(side, ports);
    if (config !== undefined) {
      const fromConfig = await ctx.use(entriesOfConfig(join(side.path, config)));
      if (fromConfig !== undefined) return fromConfig;
    }
    const manifestPath = join(side.path, 'package.json');
    if (await ports.fs.exists(manifestPath)) {
      const manifest = await attempt(async (): Promise<unknown> =>
        JSON.parse(await ports.fs.readText(manifestPath)),
      );
      const main =
        manifest.kind === 'ok' && isRecord(manifest.value) ? manifest.value['main'] : undefined;
      if (typeof main === 'string' && main !== '') {
        const name = basename(main, extname(main));
        return { [name]: `src/${name}.ts` };
      }
    }
    return { index: 'src/index.ts' };
  });

function failure(message: string): BenchError {
  return new BenchError('build/failed', 7, message);
}

export interface BundleOptions {
  readonly rslibScript?: string;
}

async function build(
  side: Worktree,
  config: string | undefined,
  ports: Ports,
  rslibScript: string | undefined,
): Promise<void> {
  const flags = config === undefined ? [] : ['-c', config];
  const result =
    rslibScript === undefined
      ? await ports.exec.run('pnpm', ['exec', 'rslib', 'build', ...flags], side.path)
      : await ports.exec.run('node', [rslibScript, 'build', ...flags], side.path);
  if (result.code !== 0) {
    const output = `${result.stderr}\n${result.stdout}`.trim();
    panic(failure(`the build exited with code ${String(result.code)}: ${output}`));
  }
}

async function readOutputs(
  side: Worktree,
  entries: EntryMap,
  ports: Ports,
): Promise<Readonly<Record<string, Uint8Array>>> {
  const dist = join(side.path, DIST);
  const names = (await ports.fs.exists(dist)) ? await ports.fs.list(dist) : [];
  const outputs: Record<string, Uint8Array> = {};
  for (const entry of Object.keys(entries)) {
    const file = names.find(
      (name) =>
        !name.endsWith('.d.ts') &&
        OUTPUT_EXTENSIONS.includes(extname(name)) &&
        basename(name, extname(name)) === entry,
    );
    if (file === undefined) {
      panic(failure(`the build left no output for entry \`${entry}\` in ${DIST}/`));
    }
    outputs[entry] = new TextEncoder().encode(await ports.fs.readText(join(dist, file)));
  }
  return outputs;
}

function generatedConfig(entries: EntryMap): string {
  return [
    `const entry = ${JSON.stringify(entries)};`,
    "export default { lib: [{ format: 'esm', bundle: true }], source: { entry }, output: { target: 'node', externals: [/^cloudflare:/], distPath: { root: './dist' }, cleanDistPath: true } };",
    '',
  ].join('\n');
}

function minifyWrapper(base: string): string {
  return [
    `import base from './${base}';`,
    'const on = (config) => ({',
    '  ...config,',
    '  output: { ...config.output, minify: true },',
    '  lib: (config.lib ?? []).map((item) => ({ ...item, output: { ...item.output, minify: true } })),',
    '});',
    "export default typeof base === 'function' ? async (env) => on(await base(env)) : on(base);",
    '',
  ].join('\n');
}

async function ownScriptFor(
  side: Worktree,
  options: BundleOptions,
  ports: Ports,
): Promise<string | undefined> {
  const hasOwn = await ports.fs.exists(join(side.path, 'node_modules', '.bin', 'rslib'));
  return hasOwn ? undefined : (options.rslibScript ?? ownRslibScript());
}

function sizesOf(
  entries: EntryMap,
  raw: Readonly<Record<string, Uint8Array>>,
  min: Readonly<Record<string, Uint8Array>>,
): BundleSizes {
  const sizes: Record<string, BundleSize> = {};
  for (const entry of Object.keys(entries)) {
    const rawBytes = raw[entry] ?? new Uint8Array(0);
    const minBytes = min[entry] ?? rawBytes;
    sizes[entry] = {
      raw: rawBytes.length,
      rawGzip: gzipSize(rawBytes),
      min: minBytes.length,
      minGzip: gzipSize(minBytes),
      minBrotli: brotliSize(minBytes),
    };
  }
  return sizes;
}

async function resolveConfig(
  side: Worktree,
  entries: EntryMap,
  projectConfig: string | undefined,
  write: (name: string, text: string) => Promise<void>,
  ports: Ports,
): Promise<{ baseConfig: string; minifies: boolean }> {
  if (projectConfig === undefined) {
    await write(GENERATED_CONFIG, generatedConfig(entries));
    return { baseConfig: GENERATED_CONFIG, minifies: false };
  }
  const text = await ports.fs.readText(join(side.path, projectConfig));
  return { baseConfig: projectConfig, minifies: /\bminify\s*:\s*true\b/.test(text) };
}

export const measureBundles = (
  side: Worktree,
  entries: EntryMap,
  ports: Ports,
  options: BundleOptions = {},
): Op<BundleSizes> =>
  op('measureBundles')(async (): Promise<BundleSizes> => {
    const ownScript = await ownScriptFor(side, options, ports);
    const projectConfig = await findConfig(side, ports);
    const written: string[] = [];
    const write = async (name: string, text: string): Promise<void> => {
      const path = join(side.path, name);
      written.push(path);
      await ports.fs.writeText(path, text);
    };
    try {
      const { baseConfig, minifies } = await resolveConfig(
        side,
        entries,
        projectConfig,
        write,
        ports,
      );
      await build(side, projectConfig === undefined ? baseConfig : undefined, ports, ownScript);
      const raw = await readOutputs(side, entries, ports);
      let min = raw;
      if (!minifies) {
        await write(MINIFY_CONFIG, minifyWrapper(baseConfig));
        await build(side, MINIFY_CONFIG, ports, ownScript);
        min = await readOutputs(side, entries, ports);
      }
      return sizesOf(entries, raw, min);
    } finally {
      for (const path of written) {
        await attempt(async () => {
          await ports.fs.remove(path);
        });
      }
    }
  });
