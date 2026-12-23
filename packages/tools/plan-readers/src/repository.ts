import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { PlanReadersError } from './errors.ts';
import type { Sources } from './plan-readers.ts';

export interface Edge {
  readonly from: string;
  readonly to: string;
  readonly kind: 'import' | 'reexport';
  readonly specifier: string;
}

export interface GeneratedRule {
  readonly pattern: string;
  readonly generator: string;
}

export interface RepositoryIndex {
  readonly tracked: ReadonlySet<string>;
  readonly edges: readonly Edge[];
  readonly exports: ReadonlyMap<string, readonly string[]>;
  readonly words: ReadonlyMap<string, ReadonlySet<string>>;
  readonly generated: readonly GeneratedRule[];
  readonly entries: ReadonlyMap<string, string>;
}

export const readRepository: (
  root: string,
  sources: Sources,
) => Op<RepositoryIndex, PlanReadersError> = notImplemented;
