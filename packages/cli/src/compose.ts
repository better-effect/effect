import { posix } from 'node:path';
import type { Program } from 'typescript';
import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { analyseEntry } from './compose/analysis.ts';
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
  return [...origins.keys()].toSorted().map((file) => ({
    file,
    origins: ORIGIN_ORDER.filter((origin) => origins.get(file)?.has(origin) === true),
  }));
}

export function buildGraph(program: Program, entry: string): FactoryGraph {
  return analyseEntry(program, entry).graph;
}

export const compose: (project: ProjectInfo, ports: Ports) => Op<ComposeResult> = notImplemented;
