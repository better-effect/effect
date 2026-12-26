import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { causeOf, cryptoIds, op, panic } from '@better-effect/core';
import type { IdSource, Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import type { Ports } from '../ports.ts';
import { compare } from '../report-model.ts';
import { gzipSize } from './bundle.ts';
import type { BundleSize } from './bundle.ts';
import type { Worktree } from './types.ts';

export type WorkersSizes = Readonly<Record<string, Omit<BundleSize, 'minBrotli'>>>;

export type WorkersBundle =
  | { readonly kind: 'measured'; readonly sizes: WorkersSizes }
  | { readonly kind: 'skipped'; readonly note: string }
  | { readonly kind: 'absent' };

type Modules = ReadonlyMap<string, Uint8Array>;

const CONFIG_NAMES: readonly string[] = Object.freeze([
  'wrangler.json',
  'wrangler.jsonc',
  'wrangler.toml',
]);

const MODULE_EXTENSIONS: readonly string[] = Object.freeze(['.js', '.mjs']);

const FOLDER_PREFIX = 'be-workers-';

const skipped = (reason: string): WorkersBundle => ({
  kind: 'skipped',
  note: `The Workers bundle is not measured: ${reason}`,
});

async function hasConfig(side: Worktree, ports: Ports): Promise<boolean> {
  for (const name of CONFIG_NAMES) {
    if (await ports.fs.exists(join(side.path, name))) return true;
  }
  return false;
}

// A folder can have the name of a module. Each other read failure stays a failure.
async function moduleBytes(path: string, ports: Ports): Promise<Uint8Array | undefined> {
  const read = await attempt(async () => ports.fs.readText(path));
  if (read.kind === 'ok') return new TextEncoder().encode(read.value);
  const listed = await attempt(async () => ports.fs.list(path));
  return listed.kind === 'ok' ? undefined : panic(causeOf(read));
}

async function readModules(folder: string, ports: Ports): Promise<Modules> {
  const names = (await ports.fs.exists(folder)) ? await ports.fs.list(folder) : [];
  const modules = new Map<string, Uint8Array>();
  for (const name of names.toSorted(compare)) {
    if (!MODULE_EXTENSIONS.includes(extname(name))) continue;
    const bytes = await moduleBytes(join(folder, name), ports);
    if (bytes !== undefined) modules.set(name, bytes);
  }
  return modules;
}

const stemOf = (name: string): string => basename(name, extname(name));

// An entry has the base name of its file, or the file name when the base name is not unique.
function entryName(file: string, files: readonly string[]): string {
  const stem = stemOf(file);
  const taken = files.some((other) => other === stem || (other !== file && stemOf(other) === stem));
  return taken ? file : stem;
}

function bundleOf(raw: Modules, min: Modules): WorkersBundle {
  const files = [...raw.keys()].filter((file) => min.has(file));
  const sizes = files.flatMap((file) => {
    const rawBytes = raw.get(file);
    const minBytes = min.get(file);
    if (rawBytes === undefined || minBytes === undefined) return [];
    const size: WorkersSizes[string] = {
      raw: rawBytes.length,
      rawGzip: gzipSize(rawBytes),
      min: minBytes.length,
      minGzip: gzipSize(minBytes),
    };
    return [[entryName(file, files), size] as const];
  });
  return sizes.length === 0
    ? skipped('`wrangler deploy --dry-run` left no `.js` or `.mjs` module.')
    : { kind: 'measured', sizes: Object.fromEntries(sizes) };
}

async function dryRunIn(
  side: Worktree,
  folder: string,
  ports: Ports,
  signal: AbortSignal,
): Promise<WorkersBundle> {
  const rawFolder = join(folder, 'raw');
  const minFolder = join(folder, 'min');
  const runs = [[rawFolder], [minFolder, '--minify']];
  for (const run of runs) {
    const result = await ports.exec.run(
      'pnpm',
      ['exec', 'wrangler', 'deploy', '--dry-run', '--outdir', ...run],
      side.path,
      { signal },
    );
    if (result.code !== 0) {
      const output = `${result.stderr}\n${result.stdout}`.trim();
      return skipped(
        `\`wrangler deploy --dry-run\` exited with code ${String(result.code)}: ${output}`,
      );
    }
  }
  return bundleOf(await readModules(rawFolder, ports), await readModules(minFolder, ports));
}

export const measureWorkersBundle = (
  side: Worktree,
  ports: Ports,
  ids: IdSource = cryptoIds,
): Op<WorkersBundle> =>
  op('measureWorkersBundle')(async (ctx): Promise<WorkersBundle> => {
    if (!(await hasConfig(side, ports))) return { kind: 'absent' };
    const version = await ports.exec.run('pnpm', ['exec', 'wrangler', '--version'], side.path, {
      signal: ctx.signal,
    });
    if (version.code !== 0) {
      return skipped('wrangler does not run in this project. Install it: `pnpm add -D wrangler`.');
    }
    const folder = join(tmpdir(), `${FOLDER_PREFIX}${ids.randomUUID()}`);
    try {
      return await dryRunIn(side, folder, ports, ctx.signal);
    } finally {
      await attempt(async () => ports.fs.remove(folder));
    }
  });
