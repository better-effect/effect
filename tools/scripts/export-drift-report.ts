import path from 'node:path';
import { parseArgs } from 'node:util';
import { ok, op, run } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { treeFailures } from './airlocks/export-drift-io.ts';
import { valueOrThrow } from './airlocks/unwrap-edge.ts';
import { TreeError } from './export-drift-error.ts';
import type { ExportMigrationError } from './export-migration-error.ts';
import { releaseExports } from './export-drift-release.ts';
import type { ModuleExports } from './export-drift-release.ts';
import { readPinnedTree } from './export-drift-tree.ts';
import { parseBundle, readBundles } from './render-export-migration.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export const EFFECT_PIN = '713030eef4e7151d84fde7cdd122917988b2bae9';
export const DEFAULT_UPSTREAM_DIR = 'ai-plans/upstream/effect-4.2.0';

const UPSTREAM_URL = 'https://github.com/Effect-TS/effect.git';
const EXIT_REPORT = 0;
const EXIT_TOOL_ERROR = 2;
const PLAIN_WORD: RegExp = /^[\w%+,./:=@-]+$/u;

interface Options {
  readonly root: string;
  readonly upstream: string;
  readonly pin: string;
}

interface Table {
  readonly names: ReadonlySet<string>;
  readonly grouped: boolean;
}

type Release = ReadonlyMap<string, ModuleExports>;
type Tables = ReadonlyMap<string, Table>;
type Failure = ExportMigrationError | TreeError;

const byText = (a: string, b: string): number => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};

function options(args: readonly string[], cwd: string): Options {
  const { values } = parseArgs({
    args: [...args],
    options: { root: { type: 'string' }, upstream: { type: 'string' }, pin: { type: 'string' } },
  });
  const root = path.resolve(cwd, values.root ?? '.');
  const upstream =
    values.upstream === undefined
      ? path.join(root, DEFAULT_UPSTREAM_DIR)
      : path.resolve(cwd, values.upstream);
  return { root, upstream, pin: values.pin ?? EFFECT_PIN };
}

function cellNames(cell: string): readonly string[] {
  const head = cell.split('`')[0] ?? '';
  if (!head.startsWith('{')) return [head];
  return head
    .replaceAll(/[{}]/gu, '')
    .split(',')
    .map((member) => (member.split(':').at(-1) ?? '').trim())
    .filter((member) => member !== '');
}

function tablesOf(root: string): Result<Tables, ExportMigrationError> {
  const bundles = readBundles(root);
  if (bundles.kind !== 'ok') return bundles;
  const cells = new Map<string, string[]>();
  for (const [bundle, text] of bundles.value) {
    const docs = parseBundle(bundle, text);
    if (docs.kind !== 'ok') return docs;
    for (const { id, rows } of docs.value) {
      cells.set(id, [...(cells.get(id) ?? []), ...rows.map((row) => row.name)]);
    }
  }
  return ok(
    new Map(
      [...cells].map(([id, names]) => [
        id,
        {
          names: new Set(names.filter((name) => !name.startsWith('*')).flatMap(cellNames)),
          grouped: names.some((name) => name.startsWith('*')),
        },
      ]),
    ),
  );
}

const publicNames = (module: ModuleExports): readonly string[] =>
  [...module.names].flatMap(([name, internal]) => (internal ? [] : [name]));

function untabled(release: Release, tables: Tables): readonly string[] {
  return [...release].flatMap(([id, module]) => {
    const count = module.names.size;
    return tables.has(id) || count === 0 ? [] : [`${id} (${String(count)})`];
  });
}

function described(
  release: Release,
  tables: Tables,
): readonly (readonly [string, Table, ModuleExports])[] {
  return [...tables].flatMap(([id, table]) => {
    const module = release.get(id);
    return module === undefined || table.grouped ? [] : [[id, table, module] as const];
  });
}

function unnamed(release: Release, tables: Tables): readonly string[] {
  return described(release, tables).flatMap(([id, table, module]) =>
    publicNames(module)
      .filter((name) => !table.names.has(name))
      .map((name) => `${id}.${name}`),
  );
}

function unknown(release: Release, tables: Tables): readonly string[] {
  return described(release, tables).flatMap(([id, table, module]) =>
    module.outside
      ? []
      : [...table.names].filter((name) => !module.names.has(name)).map((name) => `${id}.${name}`),
  );
}

function section(title: string, entries: readonly string[]): readonly string[] {
  const sorted = [...entries].toSorted(byText);
  return [`${title}: ${String(sorted.length)}`, ...sorted.map((entry) => `  ${entry}`)];
}

async function report({ root, upstream, pin }: Options): Promise<Result<string, Failure>> {
  const found = tablesOf(root);
  if (found.kind !== 'ok') return found;
  const tables = found.value;
  const read = await treeFailures(() => releaseExports(readPinnedTree(upstream, pin)));
  if (read.kind !== 'ok') return read;
  const release = read.value;
  const lacking = [...tables.keys()].filter((id) => !release.has(id));
  const outside = [...release].flatMap(([id, module]) => (module.outside ? [id] : []));
  const grouped = [...tables.values()].filter((table) => table.grouped).length;
  const lines = [
    `export drift against ${pin}`,
    ...section('modules without a table', untabled(release, tables)),
    ...section('table modules the release lacks', lacking),
    ...section('modules that re-export a package outside the release', outside),
    ...section('exports no table names', unnamed(release, tables)),
    ...section('rows the release does not export', unknown(release, tables)),
    `modules covered by a grouping row: ${String(grouped)}`,
  ];
  return ok(lines.join('\n'));
}

const shellWord = (word: string): string =>
  PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;

function problem(error: unknown, args: readonly string[], cwd: string): string {
  const message = `export-drift: ${errorMessage(error)}`;
  if (!(error instanceof TreeError) || !error.checkout) return message;
  const { upstream, pin } = options(args, cwd);
  const folder = shellWord(upstream);
  return `${message}\ngit clone --filter=blob:none ${UPSTREAM_URL} ${folder} && git -C ${folder} checkout ${shellWord(pin)}`;
}

const program = (args: readonly string[], cwd: string): Op<string, Failure> =>
  op<{ errors: Failure }>('export-drift')(async (ctx) => {
    const result = await report(options(args, cwd));
    return result.kind === 'failure' ? ctx.fail(result.error) : valueOrThrow(result);
  });

function causeOf(outcome: Result<string, Failure>): unknown {
  switch (outcome.kind) {
    case 'ok':
      return undefined;
    case 'failure':
      return outcome.error;
    case 'defect':
      return outcome.defect;
    case 'aborted':
      return outcome.reason;
    default:
      return outcome satisfies never;
  }
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const outcome = await run(program(args, cwd));
  if (outcome.kind === 'ok') {
    console.log(outcome.value);
    return EXIT_REPORT;
  }
  console.error(problem(causeOf(outcome), args, cwd));
  return EXIT_TOOL_ERROR;
}
