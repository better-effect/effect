import { join, posix, relative, sep } from 'node:path';
import { createProgram, parseJsonConfigFileContent, readConfigFile, sys } from 'typescript';
import type { Program } from 'typescript';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { writeAtomic } from './atomic-write.ts';
import { analyseEntry } from './compose/analysis.ts';
import type { EntryAnalysis } from './compose/analysis.ts';
import { findHandler, isComposed, rewriteEntry } from './compose/rewrite.ts';
import type { Ports } from './ports.ts';
import type { ProjectInfo } from './types.ts';
import { isRecord } from '@better-effect/kernel/guards';

export interface EntryPoint {
  readonly file: string;
  readonly origins: readonly ('main' | 'bin' | 'exports' | 'bundler')[];
}

export type EntryKind = 'lambda' | 'main' | 'library';

export interface FactoryNode {
  readonly key: string;
  readonly file: string;
  readonly reads: readonly string[];
}

export interface FactoryGraph {
  readonly entry: string;
  readonly factories: readonly FactoryNode[];
  readonly cycle: readonly string[];
}

export interface ComposeFallback {
  readonly entry: string;
  readonly reason: 'cycle' | 'unrecognised';
  readonly detail: string;
}

export interface ComposeResult {
  readonly changedFiles: readonly string[];
  readonly entries: readonly {
    readonly entry: string;
    readonly kind: EntryKind;
    readonly factories: number;
  }[];
  readonly fallbacks: readonly ComposeFallback[];
}

const SOURCE_ENTRY = Object.freeze(/\.(?:ts|mts|cts|tsx)$/);
const COMPILED_DIRS: ReadonlySet<string> = new Set(['dist', 'build', 'out']);
const ORIGIN_ORDER: readonly EntryPoint['origins'][number][] = Object.freeze([
  'main',
  'bin',
  'exports',
  'bundler',
]);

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

export function findEntries(project: ProjectInfo): readonly EntryPoint[] {
  const pkg = project.packageJSON;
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
  return [...origins.keys()].toSorted().map((file) => ({
    file,
    origins: ORIGIN_ORDER.filter((origin) => origins.get(file)?.has(origin) === true),
  }));
}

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

interface ComposeAccumulator {
  readonly changedFiles: string[];
  readonly entries: { entry: string; kind: EntryKind; factories: number }[];
  readonly fallbacks: ComposeFallback[];
}

interface Unusable {
  readonly fallback: Omit<ComposeFallback, 'entry'> | undefined;
}

const LAMBDA_NOT_REWIRED =
  '`handler` is not a function that runs `provide(op(event), ...)` over the wired app; it keeps its hand-written run';

function entryKind(analysis: EntryAnalysis): EntryKind {
  const handler = analysis.sf === undefined ? undefined : findHandler(analysis.sf);
  if (handler !== undefined) return 'lambda';
  return analysis.wireCall !== undefined ? 'main' : 'library';
}

function unusable(analysis: EntryAnalysis): Unusable | undefined {
  if (analysis.sf === undefined || analysis.wireCall === undefined) return { fallback: undefined };
  if (analysis.problem !== undefined) {
    return { fallback: { reason: 'unrecognised', detail: analysis.problem } };
  }
  const keys = analysis.graph.cycle;
  if (keys.length === 0) return undefined;
  const detail = `factories read each other: ${[...keys, keys[0] ?? ''].join(' -> ')}`;
  return { fallback: { reason: 'cycle', detail } };
}

const composeEntry = (
  project: ProjectInfo,
  ports: Ports,
  program: Program,
  item: { readonly entry: string; readonly absolute: string; readonly isKept: boolean },
  acc: ComposeAccumulator,
) =>
  op('composeEntry')(async (ctx): Promise<void> => {
    const { entry, absolute, isKept } = item;
    const analysis = analyseEntry(program, absolute);
    const kind = entryKind(analysis);
    const blocked = unusable(analysis);
    if (blocked !== undefined) {
      if (blocked.fallback !== undefined) acc.fallbacks.push({ entry, ...blocked.fallback });
      acc.entries.push({ entry, kind, factories: 0 });
      return;
    }
    acc.entries.push({ entry, kind, factories: analysis.graph.factories.length });
    if (isKept || isComposed(analysis)) return;
    const outcome = rewriteEntry(project, entry, analysis, kind === 'lambda');
    if (outcome.kind === 'unchanged') {
      if (outcome.reason !== undefined) {
        acc.fallbacks.push({ entry, reason: 'unrecognised', detail: outcome.reason });
      }
      return;
    }
    if (kind === 'lambda' && !outcome.text.includes('lambdaHandler(')) {
      acc.fallbacks.push({ entry, reason: 'unrecognised', detail: LAMBDA_NOT_REWIRED });
    }
    await ctx.use(writeAtomic(ports, absolute, outcome.text));
    acc.changedFiles.push(toRelative(project.cwd, absolute));
  });

export const compose = (
  project: ProjectInfo,
  ports: Ports,
  policiesFile?: string,
): Op<ComposeResult> =>
  op('compose')(async (ctx): Promise<ComposeResult> => {
    const found = findEntries(project).map(({ file }) => {
      const absolute = join(project.cwd, file);
      return { entry: file, absolute, isKept: toRelative(project.cwd, absolute) === policiesFile };
    });
    const present: typeof found = [];
    for (const item of found) if (await ports.fs.exists(item.absolute)) present.push(item);
    const program = projectProgram(
      project,
      present.map((item) => item.absolute),
    );
    const acc: ComposeAccumulator = { changedFiles: [], entries: [], fallbacks: [] };
    for (const item of present) await ctx.use(composeEntry(project, ports, program, item, acc));
    return acc;
  });
