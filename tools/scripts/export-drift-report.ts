// Compares the export names of the pinned release with the rows of the conversion tables and prints
// the differences (DL-205). A report: drift never fails a run. This module only defines `main`.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { releaseExports } from './export-drift-release.ts';
import type { ModuleExports } from './export-drift-release.ts';
import { readPinnedTree, TreeError } from './export-drift-tree.ts';
import { parseBundle, readBundles } from './render-export-migration.ts';

/** The commit of the release that the conversion tables describe (Effect 4.2.0). */
export const EFFECT_PIN = '713030eef4e7151d84fde7cdd122917988b2bae9';
/** Where the checkout of that commit is expected, relative to the repository root. */
export const DEFAULT_UPSTREAM_DIR = 'ai-plans/upstream/effect-4.2.0';

const UPSTREAM_URL = 'https://github.com/Effect-TS/effect.git';
const EXIT_REPORT = 0;
const EXIT_TOOL_ERROR = 2;

interface Options {
  readonly root: string;
  readonly upstream: string;
  readonly pin: string;
}

/** The rows of one module id, from every bundle that has a table for it. */
interface Table {
  readonly names: ReadonlySet<string>;
  /** A grouping row (`*...`) stands for names that the table does not list. */
  readonly grouped: boolean;
}

type Release = ReadonlyMap<string, ModuleExports>;
type Tables = ReadonlyMap<string, Table>;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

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

/** The export names a name cell stands for: a destructuring names its members. */
function cellNames(cell: string): readonly string[] {
  const head = cell.split('`')[0] ?? '';
  if (!head.startsWith('{')) return [head];
  return head
    .replace(/[{}]/gu, '')
    .split(',')
    .map((member) => (member.split(':').at(-1) ?? '').trim())
    .filter((member) => member !== '');
}

function tablesOf(root: string): Tables {
  const cells = new Map<string, string[]>();
  for (const [bundle, text] of readBundles(root)) {
    for (const { id, rows } of parseBundle(bundle, text)) {
      cells.set(id, [...(cells.get(id) ?? []), ...rows.map((row) => row.name)]);
    }
  }
  return new Map(
    [...cells].map(([id, names]) => [
      id,
      {
        names: new Set(names.filter((name) => !name.startsWith('*')).flatMap(cellNames)),
        grouped: names.some((name) => name.startsWith('*')),
      },
    ]),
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

/** The tables that list their names one by one, each with its module of the release. */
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
  const sorted = [...entries].sort(byText);
  return [`${title}: ${String(sorted.length)}`, ...sorted.map((entry) => `  ${entry}`)];
}

function report({ root, upstream, pin }: Options): string {
  const tables = tablesOf(root);
  const release = releaseExports(readPinnedTree(upstream, pin));
  const lacking = [...tables.keys()].filter((id) => !release.has(id));
  const outside = [...release].flatMap(([id, module]) => (module.outside ? [id] : []));
  const grouped = [...tables.values()].filter((table) => table.grouped).length;
  return [
    `export drift against ${pin}`,
    ...section('modules without a table', untabled(release, tables)),
    ...section('table modules the release lacks', lacking),
    ...section('modules that re-export a package outside the release', outside),
    ...section('exports no table names', unnamed(release, tables)),
    ...section('rows the release does not export', unknown(release, tables)),
    `modules covered by a grouping row: ${String(grouped)}`,
  ].join('\n');
}

/** The text of a tool error; a problem with the checkout adds the command that makes a good one. */
function problem(error: unknown, args: readonly string[], cwd: string): string {
  const message = `export-drift: ${error instanceof Error ? error.message : String(error)}`;
  if (!(error instanceof TreeError) || !error.checkout) return message;
  const { upstream, pin } = options(args, cwd);
  return `${message}\ngit clone --filter=blob:none ${UPSTREAM_URL} ${upstream} && git -C ${upstream} checkout ${pin}`;
}

/** Prints how the export names of the pinned release differ from the conversion tables; returns the exit code. */
export function main(args: readonly string[], cwd: string): number {
  try {
    console.log(report(options(args, cwd)));
    return EXIT_REPORT;
  } catch (error) {
    console.error(problem(error, args, cwd));
    return EXIT_TOOL_ERROR;
  }
}
