import type { CatalogueRow } from '../../row-types.ts';
import { plan } from '../factory.ts';
import type { StrictTypeCheckedRule } from './rule.ts';
import { SYNTAX_RULES } from './syntax.ts';
import { TYPED_RULES } from './typed.ts';

export interface StrictTypeCheckedBorrowed {
  readonly id: string;
  readonly level: 'error';
  readonly options: readonly unknown[];
  readonly note: string;
}

function catalogueRow(
  needs: 'syntax' | 'types',
  [id, what, how]: StrictTypeCheckedRule,
): CatalogueRow {
  return plan({
    id,
    goal: `Borrowed: ${what}`,
    severity: 'error',
    needs,
    fix: 'none',
    engine: needs === 'types' ? 'l2' : 'l1',
    letter: 'STC',
    kind: 'borrowed',
    status: 'built',
    docRow: 'lint-and-tooling-plan §4.1',
    what,
    how,
  });
}

function borrowedEntry([
  id,
  what,
  how,
  ...options
]: StrictTypeCheckedRule): StrictTypeCheckedBorrowed {
  return Object.freeze({
    id: `@typescript-eslint/${id}`,
    level: 'error',
    options: Object.freeze(options),
    note: `${what}: ${how}`,
  });
}

export const STRICT_TYPE_CHECKED_ROWS: readonly CatalogueRow[] = Object.freeze([
  ...Object.freeze(SYNTAX_RULES.map((rule) => catalogueRow('syntax', rule))),
  ...Object.freeze(TYPED_RULES.map((rule) => catalogueRow('types', rule))),
]);

export const STRICT_TYPE_CHECKED_BORROWED: readonly StrictTypeCheckedBorrowed[] = Object.freeze(
  [...SYNTAX_RULES, ...TYPED_RULES].map((rule) => borrowedEntry(rule)),
);
