import { createRequire } from 'node:module';
import { basename, dirname, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import type { Ports } from '../ports.ts';
import { BenchError } from './types.ts';
import type { Worktree } from './types.ts';

/** Entry name to source path (relative to the worktree), for example `{ lambda: 'src/index.ts' }`. */
export type EntryMap = Readonly<Record<string, string>>;

/** Sizes of one built entry, in bytes. */
export interface BundleSize {
  /** Output of the build as the project configures it. */
  readonly raw: number;
  /** Output of the build as the project configures it, gzip level 9 (comparable with a gzip-9 baseline of the plain build). */
  readonly rawGzip: number;
  /** Minified output (equal to `raw` when the project already minifies). */
  readonly min: number;
  /** Minified output, gzip level 9. */
  readonly minGzip: number;
  /** Minified output, brotli quality 11. */
  readonly minBrotli: number;
}

/** Sizes per entry name. */
export type BundleSizes = Readonly<Record<string, BundleSize>>;

/** Gzip level used for sizes. */
export const GZIP_LEVEL = 9;

/** Brotli quality used for sizes. */
export const BROTLI_QUALITY = 11;

/** Names under which a project can keep its rslib config. */
const CONFIG_NAMES: readonly string[] = [
  'rslib.config.ts',
  'rslib.config.mts',
  'rslib.config.js',
  'rslib.config.mjs',
];

/** Build output folder, relative to the worktree. */
const DIST = 'dist';

/** Temporary config that bundles the given entries when the project has no config of its own. */
const GENERATED_CONFIG = 'rslib.be-bench.config.ts';

/** Temporary config that wraps the base config with minification switched on. */
const MINIFY_CONFIG = 'rslib.be-minify.config.ts';

/** Extensions of an entry's built file. */
const OUTPUT_EXTENSIONS: readonly string[] = ['.js', '.mjs', '.cjs'];

/** Path of the `rslib` script that ships with the CLI (`@rslib/core`), used when the project has none. */
export function ownRslibScript(): string {
  const manifest = createRequire(import.meta.url).resolve('@rslib/core/package.json');
  return join(dirname(manifest), 'bin', 'rslib.js');
}

/** Size of `bytes` after gzip at level 9. */
export function gzipSize(bytes: Uint8Array): number {
  return gzipSync(bytes, { level: GZIP_LEVEL }).length;
}

/** Size of `bytes` after brotli at quality 11. */
export function brotliSize(bytes: Uint8Array): number {
  return brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } })
    .length;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function findConfig(side: Worktree, ports: Ports): Promise<string | undefined> {
  for (const name of CONFIG_NAMES) {
    if (await ports.fs.exists(join(side.path, name))) return name;
  }
  return undefined;
}

/** `source.entry` of the imported rslib config: names to a path (the first one of a list). */
async function entriesOfConfig(path: string): Promise<EntryMap | undefined> {
  try {
    const loaded: unknown = await import(`${pathToFileURL(path).href}?t=${String(Date.now())}`);
    const config = isRecord(loaded) ? loaded['default'] : undefined;
    const source = isRecord(config) ? config['source'] : undefined;
    const entry = isRecord(source) ? source['entry'] : undefined;
    if (!isRecord(entry)) return undefined;
    const found: Record<string, string> = {};
    for (const [name, value] of Object.entries(entry)) {
      const first: unknown = Array.isArray(value) ? value[0] : value;
      if (typeof first === 'string') found[name] = first;
    }
    return Object.keys(found).length > 0 ? found : undefined;
  } catch {
    return undefined;
  }
}

/** `source.entry` of the rslib config of a worktree, `undefined` when it has no config or the config names no entry. */
export async function configEntries(side: Worktree, ports: Ports): Promise<EntryMap | undefined> {
  const config = await findConfig(side, ports);
  return config === undefined ? undefined : entriesOfConfig(join(side.path, config));
}

/** Entries of a worktree: the `source.entry` of its rslib config (imported), else the entry named by package.json `main`, else `{ index: 'src/index.ts' }`. */
export async function readEntries(side: Worktree, ports: Ports): Promise<EntryMap> {
  const config = await findConfig(side, ports);
  if (config !== undefined) {
    const fromConfig = await entriesOfConfig(join(side.path, config));
    if (fromConfig !== undefined) return fromConfig;
  }
  const manifestPath = join(side.path, 'package.json');
  if (await ports.fs.exists(manifestPath)) {
    try {
      const manifest: unknown = JSON.parse(await ports.fs.readText(manifestPath));
      const main = isRecord(manifest) ? manifest['main'] : undefined;
      if (typeof main === 'string' && main !== '') {
        const name = basename(main, extname(main));
        return { [name]: `src/${name}.ts` };
      }
    } catch {
      // an unreadable manifest falls back to the default entry
    }
  }
  return { index: 'src/index.ts' };
}

function failure(message: string): BenchError {
  return new BenchError('build/failed', 7, message);
}

/** Options of {@link measureBundles}. */
export interface BundleOptions {
  /** The `rslib` script to use when the project has no `node_modules/.bin/rslib` (default: the one of the CLI's `@rslib/core`). */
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
    throw failure(`the build exited with code ${String(result.code)}: ${output}`);
  }
}

/** Built file of each entry, read as bytes. */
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
      throw failure(`the build left no output for entry \`${entry}\` in ${DIST}/`);
    }
    outputs[entry] = new TextEncoder().encode(await ports.fs.readText(join(dist, file)));
  }
  return outputs;
}

function generatedConfig(entries: EntryMap): string {
  return [
    `const entry = ${JSON.stringify(entries)};`,
    "export default { lib: [{ format: 'esm', bundle: true }], source: { entry }, output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true } };",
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

/** The rslib script of the CLI itself when the project has no rslib of its own. */
async function ownScriptFor(
  side: Worktree,
  options: BundleOptions,
  ports: Ports,
): Promise<string | undefined> {
  const hasOwn = await ports.fs.exists(join(side.path, 'node_modules', '.bin', 'rslib'));
  return hasOwn ? undefined : (options.rslibScript ?? ownRslibScript());
}

/** The size measures of every entry from its raw and minified output. */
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

/** The config to build with: the project's own or a generated one (written through `write`), and whether it minifies already. */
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

/** Builds the worktree with the project's bundler (`rslib build`, or the CLI's own rslib when the project has none; a second build with minify on when the project does not minify) and measures each entry; a failed build rejects with a `BenchError` coded `build/failed` (exit 7). */
export async function measureBundles(
  side: Worktree,
  entries: EntryMap,
  ports: Ports,
  options: BundleOptions = {},
): Promise<BundleSizes> {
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
    for (const path of written) await ports.fs.remove(path).catch(() => undefined);
  }
}
