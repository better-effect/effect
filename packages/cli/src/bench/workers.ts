import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { cryptoIds, op } from '@better-effect/core';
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

type Modules = Readonly<Record<string, Uint8Array>>;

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

async function readModules(folder: string, ports: Ports): Promise<Modules> {
  const names = (await ports.fs.exists(folder)) ? await ports.fs.list(folder) : [];
  const modules: Record<string, Uint8Array> = {};
  for (const name of names.toSorted(compare)) {
    const extension = extname(name);
    if (!MODULE_EXTENSIONS.includes(extension)) continue;
    const text = await ports.fs.readText(join(folder, name));
    modules[basename(name, extension)] = new TextEncoder().encode(text);
  }
  return modules;
}

function bundleOf(raw: Modules, min: Modules): WorkersBundle {
  const sizes: Record<string, WorkersSizes[string]> = {};
  for (const [entry, rawBytes] of Object.entries(raw)) {
    const minBytes = min[entry];
    if (minBytes === undefined) continue;
    sizes[entry] = {
      raw: rawBytes.length,
      rawGzip: gzipSize(rawBytes),
      min: minBytes.length,
      minGzip: gzipSize(minBytes),
    };
  }
  return Object.keys(sizes).length === 0
    ? skipped('`wrangler deploy --dry-run` left no `.js` or `.mjs` module.')
    : { kind: 'measured', sizes };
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
