import { join, posix, relative, sep } from 'node:path';
import { createProgram, parseJsonConfigFileContent, readConfigFile, sys } from 'typescript';
import type { Program } from 'typescript';
import { writeAtomic } from './atomic-write.ts';
import { analyseEntry } from './compose/analysis.ts';
import { findHandler, isComposed, rewriteEntry } from './compose/rewrite.ts';
import type { Ports } from './ports.ts';
import type { ProjectInfo } from './types.ts';

/** An entry point of the project. */
export interface EntryPoint {
  /** Path relative to the project root. */
  readonly file: string;
  /** Where the file is named as an entry: package.json `main`, `bin`, `exports`, or the bundler config. */
  readonly origins: readonly ('main' | 'bin' | 'exports' | 'bundler')[];
}

/** What an entry file turned out to be once read: `lambda` exports `handler`; `main` builds a wired app of its own; `library` has neither. */
export type EntryKind = 'lambda' | 'main' | 'library';

/** One factory of a map and the deps keys its first parameter reads. */
export interface FactoryNode {
  readonly key: string;
  readonly file: string;
  readonly reads: readonly string[];
}

/** Factories reachable from an entry, in build order (a factory after the ones it reads). */
export interface FactoryGraph {
  readonly entry: string;
  readonly factories: readonly FactoryNode[];
  /** Keys of one dependency cycle, empty when the graph is acyclic. */
  readonly cycle: readonly string[];
}

/** Why a part of the project was left as per-file code. */
export interface ComposeFallback {
  readonly entry: string;
  readonly reason: 'cycle' | 'unrecognised';
  readonly detail: string;
}

/** Outcome of the compose stage. */
export interface ComposeResult {
  readonly changedFiles: readonly string[];
  readonly entries: readonly {
    readonly entry: string;
    readonly kind: EntryKind;
    readonly factories: number;
  }[];
  readonly fallbacks: readonly ComposeFallback[];
}

const SOURCE_ENTRY = /\.(?:ts|mts|cts|tsx)$/;
const COMPILED_DIRS = new Set(['dist', 'build', 'out']);
const ORIGIN_ORDER: readonly EntryPoint['origins'][number][] = [
  'main',
  'bin',
  'exports',
  'bundler',
];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Every string leaf of a package.json `exports` value (conditions and subpaths are both walked). */
function stringLeaves(value: unknown): readonly string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringLeaves);
  if (isRecord(value)) return Object.values(value).flatMap(stringLeaves);
  return [];
}

function normalizeEntry(path: string): string | undefined {
  const normalized = posix.normalize(path);
  const first = normalized.split('/')[0] ?? '';
  if (!SOURCE_ENTRY.test(normalized) || normalized.endsWith('.d.ts') || COMPILED_DIRS.has(first)) {
    return undefined;
  }
  return normalized;
}

/** Source entry files named by package.json `main`, `bin`, `exports` and the bundler entries (compiled `dist` paths are skipped), sorted, one per file. */
export function findEntries(project: ProjectInfo): readonly EntryPoint[] {
  const pkg = project.packageJson;
  const bin = pkg['bin'];
  const named: Record<EntryPoint['origins'][number], readonly string[]> = {
    main: typeof pkg['main'] === 'string' ? [pkg['main']] : [],
    bin: stringLeaves(bin),
    exports: stringLeaves(pkg['exports']),
    bundler: project.bundlerEntries,
  };
  const origins = new Map<string, Set<EntryPoint['origins'][number]>>();
  for (const origin of ORIGIN_ORDER) {
    for (const path of named[origin]) {
      const file = normalizeEntry(path);
      if (file === undefined) continue;
      const set = origins.get(file) ?? new Set();
      set.add(origin);
      origins.set(file, set);
    }
  }
  return [...origins.keys()].sort().map((file) => ({
    file,
    origins: ORIGIN_ORDER.filter((origin) => origins.get(file)?.has(origin) === true),
  }));
}

/** Follows relative imports from `entry` (an absolute path in `program`) and collects the factory maps into one graph; `file` paths are absolute. */
export function buildGraph(program: Program, entry: string): FactoryGraph {
  return analyseEntry(program, entry).graph;
}

function toRelative(cwd: string, absolute: string): string {
  return relative(cwd, absolute).split(sep).join('/');
}

function projectProgram(project: ProjectInfo, entries: readonly string[]): Program {
  const configPath = join(project.cwd, project.tsconfig);
  const config = readConfigFile(configPath, (path) => sys.readFile(path));
  const parsed = parseJsonConfigFileContent(config.config ?? {}, sys, project.cwd);
  const rootNames = [...new Set([...parsed.fileNames, ...entries])];
  return createProgram({ rootNames, options: parsed.options });
}

/** Writes the composition root (and the Lambda recipe call) into each application entry. */
export async function compose(project: ProjectInfo, ports: Ports): Promise<ComposeResult> {
  const found = findEntries(project).map((entry) => ({
    entry: entry.file,
    absolute: join(project.cwd, entry.file),
  }));
  const present: typeof found = [];
  for (const item of found) if (await ports.fs.exists(item.absolute)) present.push(item);
  const program = projectProgram(
    project,
    present.map((item) => item.absolute),
  );
  const changedFiles: string[] = [];
  const entries: { entry: string; kind: EntryKind; factories: number }[] = [];
  const fallbacks: ComposeFallback[] = [];
  for (const { entry, absolute } of present) {
    const analysis = analyseEntry(program, absolute);
    const { sf, wireCall } = analysis;
    const handler = sf === undefined ? undefined : findHandler(sf);
    const kind: EntryKind =
      handler !== undefined ? 'lambda' : wireCall !== undefined ? 'main' : 'library';
    const skip = (factories: number): void => {
      entries.push({ entry, kind, factories });
    };
    if (sf === undefined || wireCall === undefined) {
      skip(0);
      continue;
    }
    if (analysis.problem !== undefined) {
      fallbacks.push({ entry, reason: 'unrecognised', detail: analysis.problem });
      skip(0);
      continue;
    }
    if (analysis.graph.cycle.length > 0) {
      const keys = analysis.graph.cycle;
      const detail = `factories read each other: ${[...keys, keys[0] ?? ''].join(' -> ')}`;
      fallbacks.push({ entry, reason: 'cycle', detail });
      skip(0);
      continue;
    }
    const count = analysis.graph.factories.length;
    skip(count);
    if (isComposed(analysis)) continue;
    const outcome = rewriteEntry(project, entry, analysis, kind === 'lambda');
    if (outcome.kind === 'unchanged') {
      if (outcome.reason !== undefined) {
        fallbacks.push({ entry, reason: 'unrecognised', detail: outcome.reason });
      }
      continue;
    }
    if (kind === 'lambda' && !outcome.text.includes('lambdaHandler(')) {
      fallbacks.push({
        entry,
        reason: 'unrecognised',
        detail:
          '`handler` is not a function that runs `provide(op(event), ...)` over the wired app; it keeps its hand-written run',
      });
    }
    await writeAtomic(ports, absolute, outcome.text);
    changedFiles.push(toRelative(project.cwd, absolute));
  }
  return { changedFiles, entries, fallbacks };
}
