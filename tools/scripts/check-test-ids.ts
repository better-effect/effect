import { argv } from 'node:process';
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

export const readCatalogueRows: (value: unknown) => {
  readonly rows: readonly CatalogueRowFacts[];
  readonly errors: readonly string[];
} = () => {
  throw new Error('not implemented');
};

export const checkTestIds: (
  rows: readonly CatalogueRowFacts[],
  mentions: readonly TestIdMention[],
) => TestIdCheck = () => {
  throw new Error('not implemented');
};

export const formatFinding: (finding: TestIdFinding) => string = () => {
  throw new Error('not implemented');
};

export const main: (args: readonly string[], cwd: string) => Promise<number> = () => {
  throw new Error('not implemented');
};

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
