import { notImplemented } from '@better-effect/kernel';
import type ts from 'typescript';
import type { ApiEntry, ApiRule, PublicApi } from '../lint-api.ts';

export const NO_DUPLICATE_CONCEPT_RULE = 'no-duplicate-concept';

export const MIN_SHAPE_MEMBERS = 2;

export interface PublicExport {
  readonly entry: ApiEntry;
  readonly packageDir: string;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly symbol: ts.Symbol;
  readonly inDeclaringPackage: boolean;
}

export const publicExports: (api: PublicApi) => readonly PublicExport[] = notImplemented;

export const isShapeCandidate: (api: PublicApi, item: PublicExport) => boolean = notImplemented;

export const noDuplicateConcept: ApiRule = {
  id: NO_DUPLICATE_CONCEPT_RULE,
  check: notImplemented,
};
