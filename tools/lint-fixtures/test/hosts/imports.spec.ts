import { beforeAll, describe, it } from '@rstest/core';
import { HOSTS, expectRowReported, loadRuns } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-01',
    file: 'export-all.ts',
    title: 'export-star re-export is reported by oxlint and no longer by eslint',
    owner: 'oxlint',
    rules: {
      oxlint: '@better-effect(no-wildcard-module-syntax)',
      eslint: 'no-restricted-syntax',
    },
  },
  {
    id: 'LH-02',
    file: 'namespace-import.ts',
    title: 'namespace import is reported by oxlint and no longer by eslint',
    owner: 'oxlint',
    rules: {
      oxlint: '@better-effect(no-wildcard-module-syntax)',
      eslint: 'no-restricted-syntax',
    },
  },
  {
    id: 'LH-03',
    file: 'inline-type-specifier.ts',
    title: 'inline type specifier is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'import(consistent-type-specifier-style)',
      eslint: 'no-restricted-syntax',
    },
  },
  {
    id: 'LH-1791',
    file: 'extraneous-dependency.ts',
    title: 'an import of a devDependency from package source is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'import/no-extraneous-dependencies' },
  },
  {
    id: 'LH-1909',
    file: 'extraneous-type-dependency.ts',
    title: 'a type-only import of an undeclared package from package source is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'import/no-extraneous-dependencies' },
  },
  {
    id: 'LH-1791-unpublished',
    file: 'extraneous-dependency.ts',
    title: 'an import of an unpublished package from package source is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'node/no-unpublished-import' },
  },
  {
    id: 'LH-1798-01',
    file: 'default-export.ts',
    title: 'default export is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'import/no-default-export' },
  },
  {
    id: 'LH-1798-04',
    file: 'mutable-export.ts',
    title: 'exported let is reported by eslint',
    owner: 'eslint',
    rules: { eslint: 'import/no-mutable-exports' },
  },
];

describe('lint hosts', () => {
  beforeAll(async () => {
    await loadRuns(HOSTS, ['violations']);
  });

  for (const row of ROWS) {
    it(`[${row.id}] ${row.title}`, () => {
      expectRowReported(row);
    });
  }
});
