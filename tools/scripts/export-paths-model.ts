import { notImplemented } from '@better-effect/kernel';
import type { ModuleDoc } from './render-export-parse.ts';

export type FindingKind = 'undecided' | 'ambiguous' | 'no-path';

export interface MappingFacts {
  readonly key: string;
  readonly fix: string;
}

export interface Finding {
  readonly kind: FindingKind;
  readonly module: string;
  readonly name: string;
  readonly disposition: string;
  readonly detail: string;
}

export const findingsOf: (
  docs: readonly ModuleDoc[],
  mapping: ReadonlyMap<string, MappingFacts>,
) => readonly Finding[] = notImplemented;
