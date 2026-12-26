import { notImplemented } from '@better-effect/kernel';
import type { TestIdMention } from './test-id-map.ts';

export interface CatalogueRowFacts {
  readonly id: string;
  readonly kind: 'migrate' | 'enforce' | 'borrowed';
  readonly status: 'built' | 'backlog';
}

export interface TestIdFinding {
  readonly code: 'be/rule-without-test' | 'be/unknown-rule-in-test';
  readonly id: string;
  readonly location: string | undefined;
}

export interface TestIdCheck {
  readonly findings: readonly TestIdFinding[];
  readonly required: number;
  readonly mapSize: number;
}

export const readCatalogueRows: (
  value: unknown,
  source: string,
) => {
  readonly rows: readonly CatalogueRowFacts[];
  readonly errors: readonly string[];
} = notImplemented;

export const checkTestIds: (
  rows: readonly CatalogueRowFacts[],
  mentions: readonly TestIdMention[],
) => TestIdCheck = notImplemented;

export const formatFinding: (finding: TestIdFinding, rowsFile: string) => string = notImplemented;
