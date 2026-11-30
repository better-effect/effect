/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Program } from 'typescript';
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

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Source entry files named by package.json `main`, `bin`, `exports` and the bundler entries (compiled `dist` paths are skipped), sorted, one per file. */
export function findEntries(_project: ProjectInfo): readonly EntryPoint[] {
  return notImplemented();
}

/** Follows relative imports from `entry` (an absolute path in `program`) and collects the factory maps into one graph; `file` paths are absolute. */
export function buildGraph(_program: Program, _entry: string): FactoryGraph {
  return notImplemented();
}

/** Writes the composition root (and the Lambda recipe call) into each application entry. */
export function compose(_project: ProjectInfo, _ports: Ports): Promise<ComposeResult> {
  return notImplemented();
}
